import { createRoute, type OpenAPIHono } from "@hono/zod-openapi";
import { roleHasPermission } from "@propfirmcore/access/server";
import {
    type FirmConfig,
    type FirmView,
    firmConfigWriteSchema,
    firmViewSchema,
} from "@propfirmcore/contracts/firm";
import type { Db } from "@propfirmcore/db";
import {
    type BrokerSecrets,
    brokerSecrets,
    loadBrokerSecrets,
} from "@/modules/brokers/index.ts";
import type { Auth } from "@/shared/auth.ts";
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

type Holder = { current: FirmConfig };

type Deps = { db: Db; auth: Auth; holder: Holder };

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

export function mountFirm(app: OpenAPIHono, deps: Deps) {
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
            const session = await deps.auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) throw new Problem(401);
            if (!roleHasPermission(roleOf(session.user), "firm", "read")) {
                throw new Problem(403);
            }
            return c.json(firmView(deps.holder.current), 200);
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
            const session = await deps.auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) throw new Problem(401);
            if (!roleHasPermission(roleOf(session.user), "firm", "write")) {
                throw new Problem(403);
            }
            const body = c.req.valid("json");
            if (body.id !== deps.holder.current.id) {
                throw new Problem(409, "firm_id_immutable", "id is immutable");
            }
            const unknown = unknownIds(body, deps.holder.current);
            if (unknown.length) {
                throw new Problem(
                    422,
                    "unknown_id",
                    `unknown id: ${unknown.join(", ")}`,
                );
            }
            const used = await usedIds(deps.db);
            const stuck = missingInUse(body, used);
            if (stuck.length) {
                throw new Problem(409, "in_use", `in use: ${stuck.join(", ")}`);
            }
            await replaceFirm(deps.db, body);
            const live = await loadFirm(deps.db, body.id);
            deps.holder.current = live;
            await loadBrokerSecrets(deps.db);
            return c.json(firmView(live), 200);
        },
    );
}
