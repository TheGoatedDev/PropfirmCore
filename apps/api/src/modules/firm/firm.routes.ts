import { createRoute, type OpenAPIHono } from "@hono/zod-openapi";
import { roleHasPermission } from "@propfirmcore/access/server";
import {
    type FirmConfig,
    type FirmView,
    firmConfigWriteSchema,
    firmViewSchema,
} from "@propfirmcore/contracts/firm";
import type { AppEnv } from "@/container.ts";
import {
    type BrokerSecrets,
    brokerSecrets,
    loadBrokerSecrets,
} from "@/modules/brokers/index.ts";
import { httpDesc } from "@/shared/http.ts";
import { tags } from "@/shared/openapi.ts";
import { Problem, problem } from "@/shared/problem.ts";
import { roleOf } from "@/shared/session.ts";
import {
    loadFirm,
    missingInUse,
    replaceFirm,
    unknownIds,
    usedIds,
} from "./firm.repo.ts";

export function firmView(
    firm: FirmConfig,
    secrets: BrokerSecrets = brokerSecrets,
): FirmView {
    return {
        ...firm,
        brokers: firm.brokers.map((b) => {
            const s = secrets.get(b.id);
            return {
                ...b,
                hasIngestKey: Boolean(s?.ingestKeyHash),
                hasBridgeKey: Boolean(s?.bridgeKey),
            };
        }),
    };
}

export function mountFirm(app: OpenAPIHono<AppEnv>) {
    app.openapi(
        createRoute({
            method: "get",
            path: "/firm",
            operationId: "getFirm",
            summary: "Get the live Firm config",
            tags: [tags.firm],
            responses: {
                200: {
                    description: "The live Firm config.",
                    content: {
                        "application/json": { schema: firmViewSchema },
                    },
                },
                401: problem(httpDesc.unauthorized),
                403: problem(httpDesc.forbidden),
            },
        }),
        async (c) => {
            const { auth, firm, secrets } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) throw new Problem(401);
            if (!roleHasPermission(roleOf(session.user), "firm", "read")) {
                throw new Problem(403);
            }
            return c.json(firmView(firm, secrets), 200);
        },
    );

    app.openapi(
        createRoute({
            method: "put",
            path: "/firm",
            operationId: "replaceFirm",
            summary: "Replace the Firm config",
            tags: [tags.firm],
            request: {
                body: {
                    content: {
                        "application/json": { schema: firmConfigWriteSchema },
                    },
                    required: true,
                },
            },
            responses: {
                200: {
                    description: "The live Firm config after replace.",
                    content: {
                        "application/json": { schema: firmViewSchema },
                    },
                },
                400: problem(httpDesc.badRequest),
                401: problem(httpDesc.unauthorized),
                403: problem(httpDesc.forbidden),
                409: problem(
                    "The id changed, or a product or broker still in use is missing.",
                ),
                422: problem(httpDesc.invalid),
            },
        }),
        async (c) => {
            const {
                auth,
                firmHolder: holder,
                db,
                secrets,
            } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) throw new Problem(401);
            if (!roleHasPermission(roleOf(session.user), "firm", "write")) {
                throw new Problem(403);
            }
            const body = c.req.valid("json");
            if (body.id !== holder.current.id) {
                throw new Problem(409, "firm_id_immutable", "id is immutable");
            }
            const unknown = unknownIds(body, holder.current);
            if (unknown.length) {
                throw new Problem(
                    422,
                    "unknown_id",
                    `unknown id: ${unknown.join(", ")}`,
                );
            }
            const used = await usedIds(db);
            const stuck = missingInUse(body, used);
            if (stuck.length) {
                throw new Problem(409, "in_use", `in use: ${stuck.join(", ")}`);
            }
            await replaceFirm(db, body);
            const live = await loadFirm(db, body.id);
            holder.current = live;
            await loadBrokerSecrets(db, secrets);
            return c.json(firmView(live, secrets), 200);
        },
    );
}
