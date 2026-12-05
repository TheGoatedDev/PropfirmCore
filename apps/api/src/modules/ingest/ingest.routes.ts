import { createRoute, type OpenAPIHono } from "@hono/zod-openapi";
import {
    fillsAcceptedSchema,
    ingestFillsBodySchema,
    snapshotAcceptedSchema,
    snapshotFromWire,
    snapshotWireSchema,
} from "@propfirmcore/contracts/ingest";
import { idParamSchema } from "@propfirmcore/contracts/shared";
import {
    tradingAccountToWire,
    tradingAccountWireSchema,
} from "@propfirmcore/contracts/trading-accounts";
import { event } from "@propfirmcore/telemetry";
import { ResultAsync } from "neverthrow";
import type { AppEnv } from "@/container.ts";
import { matchIngestKey } from "@/modules/brokers/index.ts";
import { getById } from "@/modules/trading-accounts/index.ts";
import { orProblem, toProblem } from "@/shared/errors.ts";
import { httpDesc } from "@/shared/http.ts";
import { tags } from "@/shared/openapi.ts";
import { Problem, problem } from "@/shared/problem.ts";
import { bearerKey, requireIngestKey } from "./ingest-key.ts";

export function mountIngest(app: OpenAPIHono<AppEnv>) {
    app.use("/ingest/*", requireIngestKey());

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
                        "application/json": {
                            schema: tradingAccountWireSchema,
                        },
                    },
                },
                401: problem(httpDesc.unauthorized),
                404: problem(httpDesc.notFound),
            },
        }),
        async (c) => {
            const { db, secrets, firm } = c.var.scope.cradle;
            const { id } = c.req.valid("param");
            event.set({ "app.trading_account.id": id });
            const account = await getById(db, id);
            if (
                !account ||
                account.brokerId !==
                    matchIngestKey(
                        secrets,
                        bearerKey(c.req.header("authorization")),
                    )
            ) {
                throw new Problem(404);
            }
            return c.json(
                tradingAccountToWire(account, firm.checkout.currency),
                200,
            );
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
                    content: {
                        "application/json": { schema: snapshotWireSchema },
                    },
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
            const { db, secrets, publish, firm } = c.var.scope.cradle;
            const { id } = c.req.valid("param");
            const wire = c.req.valid("json");
            const currency = firm.checkout.currency.toUpperCase();
            if (wire.currency !== currency) {
                throw new Problem(
                    422,
                    "currency_mismatch",
                    `Send money in ${currency}, the firm's currency.`,
                    [{ path: "currency", message: `Expected ${currency}.` }],
                );
            }
            const body = snapshotFromWire(wire);
            event.set({ "app.trading_account.id": id });
            const account = await getById(db, id);
            if (
                !account ||
                account.brokerId !==
                    matchIngestKey(
                        secrets,
                        bearerKey(c.req.header("authorization")),
                    )
            ) {
                throw new Problem(404);
            }
            event.set({ "app.ingest.kind": "snapshot" });
            orProblem(
                await ResultAsync.fromThrowable(
                    () => publish.snapshot({ accountId: id, ...body }),
                    (err) => {
                        event.exception(err);
                        return "ingest_unavailable" as const;
                    },
                )(),
            );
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
            const { db, secrets, payouts, publish } = c.var.scope.cradle;
            const { id } = c.req.valid("param");
            const body = c.req.valid("json");
            event.set({ "app.trading_account.id": id });
            const account = await getById(db, id);
            if (
                !account ||
                account.brokerId !==
                    matchIngestKey(
                        secrets,
                        bearerKey(c.req.header("authorization")),
                    )
            ) {
                throw new Problem(404);
            }
            event.set({
                "app.ingest.kind": "fills",
                "app.ingest.fill_count": body.fills.length,
            });
            if (await payouts.fillsFrozen(account)) {
                throw toProblem("frozen");
            }
            orProblem(
                await ResultAsync.fromThrowable(
                    () => publish.fills({ accountId: id, fills: body.fills }),
                    (err) => {
                        event.exception(err);
                        return "ingest_unavailable" as const;
                    },
                )(),
            );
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
