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
import { httpDesc } from "@/shared/http.ts";
import { log } from "@/shared/logger.ts";
import { tags } from "@/shared/openapi.ts";
import { Problem, problem } from "@/shared/problem.ts";
import type { IngestPublish } from "./ingest-bus.ts";
import { bearerKey, requireIngestKey } from "./ingest-key.ts";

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
            operationId: "getIngestTradingAccount",
            summary: "Get a trading account as its Broker",
            tags: [tags.ingest],
            security: [{ ingestKey: [] }],
            request: { params: idParamSchema },
            responses: {
                200: {
                    description: "The trading account.",
                    content: {
                        "application/json": { schema: tradingAccountSchema },
                    },
                },
                401: problem(httpDesc.unauthorized),
                404: problem(httpDesc.notFound),
            },
        }),
        async (c) => {
            const { id } = c.req.valid("param");
            const account = await getById(deps.db, id);
            if (
                !account ||
                account.brokerId !==
                    matchIngestKey(
                        deps.secrets,
                        bearerKey(c.req.header("authorization")),
                    )
            ) {
                throw new Problem(404);
            }
            return c.json(account, 200);
        },
    );

    app.openapi(
        createRoute({
            method: "post",
            path: "/ingest/trading-accounts/{id}/snapshots",
            operationId: "submitSnapshot",
            summary: "Push an equity snapshot",
            tags: [tags.ingest],
            security: [{ ingestKey: [] }],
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
                400: problem(httpDesc.badRequest),
                401: problem(httpDesc.unauthorized),
                404: problem(httpDesc.notFound),
                503: problem(httpDesc.unavailable),
                422: problem(httpDesc.invalid),
            },
        }),
        async (c) => {
            const { id } = c.req.valid("param");
            const body = c.req.valid("json");
            const account = await getById(deps.db, id);
            if (
                !account ||
                account.brokerId !==
                    matchIngestKey(
                        deps.secrets,
                        bearerKey(c.req.header("authorization")),
                    )
            ) {
                throw new Problem(404);
            }
            try {
                await deps.publish.snapshot({ accountId: id, ...body });
            } catch (err) {
                log.error({ err, accountId: id, kind: "snapshot" });
                throw new Problem(503, "ingest_unavailable");
            }
            return c.json({ accountId: id, externalId: body.externalId }, 202);
        },
    );

    app.openapi(
        createRoute({
            method: "post",
            path: "/ingest/trading-accounts/{id}/fills",
            operationId: "submitFills",
            summary: "Push fills",
            tags: [tags.ingest],
            security: [{ ingestKey: [] }],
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
                400: problem(httpDesc.badRequest),
                401: problem(httpDesc.unauthorized),
                404: problem(httpDesc.notFound),
                409: problem(httpDesc.conflict),
                503: problem(httpDesc.unavailable),
                422: problem(httpDesc.invalid),
            },
        }),
        async (c) => {
            const { id } = c.req.valid("param");
            const body = c.req.valid("json");
            const account = await getById(deps.db, id);
            if (
                !account ||
                account.brokerId !==
                    matchIngestKey(
                        deps.secrets,
                        bearerKey(c.req.header("authorization")),
                    )
            ) {
                throw new Problem(404);
            }
            if (await fillsFrozenForAccount(deps.db, deps.firm, account)) {
                throw new Problem(
                    409,
                    "frozen",
                    "Trading is frozen until the pending payout is decided.",
                );
            }
            try {
                await deps.publish.fills({ accountId: id, fills: body.fills });
            } catch (err) {
                log.error({ err, accountId: id, kind: "fills" });
                throw new Problem(503, "ingest_unavailable");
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
