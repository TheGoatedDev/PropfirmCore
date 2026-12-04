import { createRoute, type OpenAPIHono } from "@hono/zod-openapi";
import { roleHasPermission } from "@propfirmcore/access/server";
import {
    ingestKeyCreatedSchema,
    setBridgeKeyBodySchema,
} from "@propfirmcore/contracts/brokers";
import {
    type BrokerView,
    brokerViewSchema,
} from "@propfirmcore/contracts/firm";
import { idParamSchema } from "@propfirmcore/contracts/shared";
import { brokerOf } from "@propfirmcore/domain";
import type { Context } from "hono";
import type { AppEnv } from "@/container.ts";
import { firmView } from "@/modules/firm/index.ts";
import { httpDesc } from "@/shared/http.ts";
import { tags } from "@/shared/openapi.ts";
import { Problem, problem } from "@/shared/problem.ts";
import { roleOf } from "@/shared/session.ts";
import {
    loadBrokerSecrets,
    revokeIngestKey,
    rotateIngestKey,
    setBridgeKey,
} from "./credentials.ts";

const errors = {
    401: problem(httpDesc.unauthorized),
    403: problem(httpDesc.forbidden),
    404: problem(httpDesc.notFound),
    422: problem(httpDesc.invalid),
};

const brokerView = {
    description: "The Broker with key flags.",
    content: { "application/json": { schema: brokerViewSchema } },
};

export function mountBrokerCredentials(app: OpenAPIHono<AppEnv>) {
    async function gate(c: Context<AppEnv>): Promise<401 | 403 | undefined> {
        const session = await c.var.scope.cradle.auth.api.getSession({
            headers: c.req.raw.headers,
        });
        if (!session) return 401;
        if (!roleHasPermission(roleOf(session.user), "broker", "credentials")) {
            return 403;
        }
        return undefined;
    }

    async function viewOf(
        c: Context<AppEnv>,
        id: string,
    ): Promise<BrokerView | undefined> {
        const { db, firm, secrets } = c.var.scope.cradle;
        await loadBrokerSecrets(db, secrets);
        return firmView(firm, secrets).brokers.find((b) => b.id === id);
    }

    app.openapi(
        createRoute({
            method: "post",
            path: "/brokers/{id}/rotate-ingest-key",
            operationId: "rotateIngestKey",
            tags: [tags.brokers],
            summary: "Rotate a Broker's Ingest key",
            description:
                "Makes a new Ingest key and returns it once. The old key stops working now.",
            request: { params: idParamSchema },
            responses: {
                200: {
                    description: "The new Ingest key.",
                    content: {
                        "application/json": { schema: ingestKeyCreatedSchema },
                    },
                },
                ...errors,
            },
        }),
        async (c) => {
            const { db, secrets } = c.var.scope.cradle;
            const denied = await gate(c);
            if (denied === 401) throw new Problem(401);
            if (denied === 403) throw new Problem(403);
            const { id } = c.req.valid("param");
            const key = await rotateIngestKey(db, id);
            if (!key) throw new Problem(404);
            await loadBrokerSecrets(db, secrets);
            return c.json({ ingestKey: key }, 200);
        },
    );

    app.openapi(
        createRoute({
            method: "delete",
            path: "/brokers/{id}/ingest-key",
            operationId: "revokeIngestKey",
            tags: [tags.brokers],
            summary: "Revoke a Broker's Ingest key",
            description: "Ingest for this Broker is refused until a rotate.",
            request: { params: idParamSchema },
            responses: { 204: { description: "Revoked." }, ...errors },
        }),
        async (c) => {
            const { db, secrets } = c.var.scope.cradle;
            const denied = await gate(c);
            if (denied === 401) throw new Problem(401);
            if (denied === 403) throw new Problem(403);
            const { id } = c.req.valid("param");
            if (!(await revokeIngestKey(db, id))) {
                throw new Problem(404);
            }
            await loadBrokerSecrets(db, secrets);
            return c.body(null, 204);
        },
    );

    app.openapi(
        createRoute({
            method: "put",
            path: "/brokers/{id}/bridge-key",
            operationId: "replaceBridgeKey",
            tags: [tags.brokers],
            summary: "Set or clear a Broker's Bridge key",
            description: "Only for a Broker whose bridge provider is webhook.",
            request: {
                params: idParamSchema,
                body: {
                    content: {
                        "application/json": { schema: setBridgeKeyBodySchema },
                    },
                    required: true,
                },
            },
            responses: {
                200: brokerView,
                400: problem(httpDesc.badRequest),
                409: problem("The Broker's bridge is not a webhook bridge."),
                ...errors,
            },
        }),
        async (c) => {
            const { firm, db } = c.var.scope.cradle;
            const denied = await gate(c);
            if (denied === 401) throw new Problem(401);
            if (denied === 403) throw new Problem(403);
            const { id } = c.req.valid("param");
            const { key } = c.req.valid("json");
            const broker = brokerOf(firm, id);
            if (!broker) throw new Problem(404);
            if (broker.bridge.provider !== "webhook" && key !== null) {
                throw new Problem(
                    409,
                    "bridge_not_webhook",
                    "A Bridge key needs a webhook bridge.",
                );
            }
            if (!(await setBridgeKey(db, id, key))) {
                throw new Problem(404);
            }
            const view = await viewOf(c, id);
            if (!view) throw new Problem(404);
            return c.json(view, 200);
        },
    );
}
