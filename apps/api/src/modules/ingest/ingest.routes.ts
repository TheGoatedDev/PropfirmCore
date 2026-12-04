import { createRoute, type OpenAPIHono } from "@hono/zod-openapi";
import type { FirmConfig } from "@propfirmcore/contracts/firm";
import {
    fillsAcceptedSchema,
    ingestFillsBodySchema,
    snapshotAcceptedSchema,
    snapshotSchema,
} from "@propfirmcore/contracts/ingest";
import { idParamSchema } from "@propfirmcore/contracts/shared";
import { tradingAccountSchema } from "@propfirmcore/contracts/trading-accounts";
import type { Db } from "@propfirmcore/db";
import { type BrokerSecrets, matchIngestKey } from "@/modules/brokers/index.ts";
import { fillsFrozenForAccount } from "@/modules/payouts/index.ts";
import { getById } from "@/modules/trading-accounts/index.ts";
import { errorSchema, httpDesc } from "@/shared/http.ts";
import { log } from "@/shared/logger.ts";
import { tags } from "@/shared/openapi.ts";
import type { IngestPublish } from "./ingest-bus.ts";
import { requireIngestKey } from "./ingest-key.ts";

type Deps = {
    secrets: BrokerSecrets;
    db: Db;
    firm: FirmConfig;
    publish: IngestPublish;
};

export function mountIngest(app: OpenAPIHono, deps: Deps) {
    app.use("/ingest/*", requireIngestKey(deps.secrets));

    app.openapi(
        createRoute({
            method: "get",
            path: "/ingest/trading-accounts/{id}",
            tags: [tags.ingest],
            security: [{ apiKey: [] }],
            request: { params: idParamSchema },
            responses: {
                200: {
                    description: "The trading account.",
                    content: {
                        "application/json": { schema: tradingAccountSchema },
                    },
                },
                401: {
                    description: httpDesc.unauthorized,
                    content: { "application/json": { schema: errorSchema } },
                },
                404: {
                    description: httpDesc.notFound,
                    content: { "application/json": { schema: errorSchema } },
                },
            },
        }),
        async (c) => {
            const { id } = c.req.valid("param");
            const account = await getById(deps.db, id);
            if (
                !account ||
                account.brokerId !==
                    matchIngestKey(deps.secrets, c.req.header("x-api-key"))
            ) {
                return c.json({ error: "not found" }, 404);
            }
            return c.json(account, 200);
        },
    );

    app.openapi(
        createRoute({
            method: "post",
            path: "/ingest/trading-accounts/{id}/snapshot",
            tags: [tags.ingest],
            security: [{ apiKey: [] }],
            request: {
                params: idParamSchema,
                body: {
                    content: { "application/json": { schema: snapshotSchema } },
                    required: true,
                },
            },
            responses: {
                202: {
                    description: httpDesc.accepted,
                    content: {
                        "application/json": { schema: snapshotAcceptedSchema },
                    },
                },
                400: {
                    description: httpDesc.badRequest,
                    content: { "application/json": { schema: errorSchema } },
                },
                401: {
                    description: httpDesc.unauthorized,
                    content: { "application/json": { schema: errorSchema } },
                },
                404: {
                    description: httpDesc.notFound,
                    content: { "application/json": { schema: errorSchema } },
                },
                503: {
                    description: httpDesc.unavailable,
                    content: { "application/json": { schema: errorSchema } },
                },
            },
        }),
        async (c) => {
            const { id } = c.req.valid("param");
            const body = c.req.valid("json");
            const account = await getById(deps.db, id);
            if (
                !account ||
                account.brokerId !==
                    matchIngestKey(deps.secrets, c.req.header("x-api-key"))
            ) {
                return c.json({ error: "not found" }, 404);
            }
            try {
                await deps.publish.snapshot({ accountId: id, ...body });
            } catch (err) {
                log.error({ err, accountId: id, kind: "snapshot" });
                return c.json({ error: "unavailable" }, 503);
            }
            return c.json({ accountId: id, externalId: body.externalId }, 202);
        },
    );

    app.openapi(
        createRoute({
            method: "post",
            path: "/ingest/trading-accounts/{id}/fills",
            tags: [tags.ingest],
            security: [{ apiKey: [] }],
            request: {
                params: idParamSchema,
                body: {
                    content: {
                        "application/json": { schema: ingestFillsBodySchema },
                    },
                    required: true,
                },
            },
            responses: {
                202: {
                    description: httpDesc.accepted,
                    content: {
                        "application/json": { schema: fillsAcceptedSchema },
                    },
                },
                400: {
                    description: httpDesc.badRequest,
                    content: { "application/json": { schema: errorSchema } },
                },
                401: {
                    description: httpDesc.unauthorized,
                    content: { "application/json": { schema: errorSchema } },
                },
                404: {
                    description: httpDesc.notFound,
                    content: { "application/json": { schema: errorSchema } },
                },
                409: {
                    description: httpDesc.conflict,
                    content: { "application/json": { schema: errorSchema } },
                },
                503: {
                    description: httpDesc.unavailable,
                    content: { "application/json": { schema: errorSchema } },
                },
            },
        }),
        async (c) => {
            const { id } = c.req.valid("param");
            const body = c.req.valid("json");
            const account = await getById(deps.db, id);
            if (
                !account ||
                account.brokerId !==
                    matchIngestKey(deps.secrets, c.req.header("x-api-key"))
            ) {
                return c.json({ error: "not found" }, 404);
            }
            if (await fillsFrozenForAccount(deps.db, deps.firm, account)) {
                return c.json({ error: "frozen" }, 409);
            }
            try {
                await deps.publish.fills({ accountId: id, fills: body.fills });
            } catch (err) {
                log.error({ err, accountId: id, kind: "fills" });
                return c.json({ error: "unavailable" }, 503);
            }
            return c.json(
                {
                    accountId: id,
                    externalIds: body.fills.map((f) => f.externalId),
                },
                202,
            );
        },
    );
}
