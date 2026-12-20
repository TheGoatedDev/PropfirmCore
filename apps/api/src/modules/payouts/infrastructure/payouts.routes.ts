import type { OpenAPIHono } from "@hono/zod-openapi";
import { createRoute } from "@hono/zod-openapi";
import { roleHasPermission } from "@propfirmcore/access/server";
import type {
    DestinationDetails,
    Payout,
    PayoutOut,
} from "@propfirmcore/contracts/payouts";
import {
    payoutListSchema,
    payoutOutSchema,
    requestPayoutBodySchema,
} from "@propfirmcore/contracts/payouts";
import {
    fromMinor,
    idParamSchema,
    toMinor,
} from "@propfirmcore/contracts/shared";
import type { Db } from "@propfirmcore/db";
import { event } from "@propfirmcore/telemetry";
import type { AppEnv } from "@/container.ts";
import type { Payouts } from "@/modules/payouts/application/payouts.service.ts";
import { payoutsCsv } from "@/modules/payouts/infrastructure/payout-csv.ts";
import type { PayoutExtras } from "@/modules/payouts/infrastructure/payouts.repo.ts";
import {
    accountOwner,
    getPayout,
    listApprovedForExport,
    listPayouts,
    payoutExtras,
} from "@/modules/payouts/infrastructure/payouts.repo.ts";
import { railFor } from "@/modules/payouts/infrastructure/rails/index.ts";
import { orProblem, toProblem } from "@/shared/errors.ts";
import { httpDesc, locationHeader, v1Path } from "@/shared/http.ts";
import { idempotencyHeaderSchema } from "@/shared/idempotency.ts";
import { tags } from "@/shared/openapi.ts";
import { createdAtListQuerySchema } from "@/shared/pagination.ts";
import { Problem, problem } from "@/shared/problem.ts";
import { roleOf } from "@/shared/session.ts";

/** Money on the wire is integer minor units with an upper-case ISO code. */
function payoutOut(p: Payout, extras: Map<string, PayoutExtras>): PayoutOut {
    return {
        ...p,
        amount: toMinor(p.amount, p.currency),
        currency: p.currency.toUpperCase(),
        createdAt: p.createdAt.toISOString(),
        sendingSince: p.sendingSince?.toISOString() ?? null,
        destination: extras.get(p.id)?.destination ?? null,
        traderName: extras.get(p.id)?.traderName ?? "",
    };
}

async function outOne(db: Db, p: Payout) {
    return payoutOut(p, await payoutExtras(db, [p]));
}

async function outPage<T extends { data: Payout[] }>(db: Db, page: T) {
    const extras = await payoutExtras(db, page.data);
    return { ...page, data: page.data.map((p) => payoutOut(p, extras)) };
}

export function mountPayouts(app: OpenAPIHono<AppEnv>) {
    app.openapi(
        createRoute({
            method: "post",
            path: "/trading-accounts/{id}/payouts",
            operationId: "createPayout",
            summary: "Request a payout",
            tags: [tags.payouts],
            request: {
                params: idParamSchema,
                headers: idempotencyHeaderSchema,
                body: {
                    content: {
                        "application/json": { schema: requestPayoutBodySchema },
                    },
                    required: true,
                },
            },
            responses: {
                201: {
                    description: "Payout requested. Status is pending.",
                    headers: locationHeader,
                    content: {
                        "application/json": { schema: payoutOutSchema },
                    },
                },
                400: problem(httpDesc.badRequest),
                401: problem(httpDesc.unauthorized),
                403: problem(httpDesc.forbidden),
                404: problem(httpDesc.notFound),
                409: problem(httpDesc.stateConflict),
                422: problem(httpDesc.invalid),
                502: problem(httpDesc.bridgeFailed),
            },
        }),
        async (c) => {
            const { auth, db, firm, payouts } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            const { id } = c.req.valid("param");
            const { amount, destinationId } = c.req.valid("json");
            const { payout } = orProblem(
                await payouts.request({
                    userId: session.user.id,
                    tradingAccountId: id,
                    amount: fromMinor(amount, firm.checkout.currency),
                    destinationId,
                })
            );
            c.header("Location", v1Path(`/payouts/${payout.id}`));
            return c.json(await outOne(db, payout), 201);
        }
    );

    app.openapi(
        createRoute({
            method: "get",
            path: "/trading-accounts/{id}/payouts",
            operationId: "listTradingAccountPayouts",
            summary: "List a trading account's payouts",
            tags: [tags.payouts],
            request: { params: idParamSchema, query: createdAtListQuerySchema },
            responses: {
                200: {
                    description: "Payouts on this trading account, by id.",
                    content: {
                        "application/json": { schema: payoutListSchema },
                    },
                },
                401: problem(httpDesc.unauthorized),
                404: problem(httpDesc.notFound),
                422: problem(httpDesc.invalid),
            },
        }),
        async (c) => {
            const { auth, db } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            const { id } = c.req.valid("param");
            event.set({ "app.trading_account.id": id });
            const owner = await accountOwner(db, id);
            if (owner === undefined) {
                throw new Problem(404);
            }
            const role = roleOf(session.user);
            const own = owner === session.user.id;
            if (
                !(
                    own ||
                    roleHasPermission(role, "tradingAccount", "read") ||
                    roleHasPermission(role, "payout", "read")
                )
            ) {
                throw new Problem(404);
            }
            const page = await listPayouts(
                db,
                { tradingAccountId: id },
                c.req.valid("query")
            );
            event.set({ "app.payout.count": page.data.length });
            return c.json(await outPage(db, page), 200);
        }
    );

    app.openapi(
        createRoute({
            method: "get",
            path: "/payouts",
            operationId: "listPayouts",
            summary: "List payouts",
            tags: [tags.payouts],
            request: { query: createdAtListQuerySchema },
            responses: {
                200: {
                    description: "Payouts you can see, by id.",
                    content: {
                        "application/json": { schema: payoutListSchema },
                    },
                },
                401: problem(httpDesc.unauthorized),
                422: problem(httpDesc.invalid),
            },
        }),
        async (c) => {
            const { auth, db } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            const role = roleOf(session.user);
            const page = await listPayouts(
                db,
                roleHasPermission(role, "payout", "list")
                    ? {}
                    : { userId: session.user.id },
                c.req.valid("query")
            );
            event.set({ "app.payout.count": page.data.length });
            return c.json(await outPage(db, page), 200);
        }
    );

    // Registered before /payouts/{id} so "export" is not read as an id.
    app.openapi(
        createRoute({
            method: "get",
            path: "/payouts/export",
            operationId: "exportApprovedPayouts",
            summary: "Export approved payouts as CSV",
            description:
                "Every approved payout the firm pays by hand (no rail for its destination kind), oldest first, with full destination details, for the firm's bank batch. Mark each paid once the cash is sent.",
            tags: [tags.payouts],
            responses: {
                200: {
                    description: "Approved payouts. Amounts in major units.",
                    content: { "text/csv": { schema: { type: "string" } } },
                },
                401: problem(httpDesc.unauthorized),
                403: problem(httpDesc.forbidden),
                503: problem(
                    "DATA_ENCRYPTION_KEY is not set, so destinations cannot be read."
                ),
            },
        }),
        async (c) => {
            const { auth, db } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            if (!roleHasPermission(roleOf(session.user), "payout", "pay")) {
                throw new Problem(403);
            }
            const { dataKey, firm } = c.var.scope.cradle;
            // A payout whose destination has a rail is sent by Pay, not the bank batch.
            const rows = (await listApprovedForExport(db)).filter(
                (r) => !(r.kind && railFor(firm, r.kind))
            );
            if (rows.some((r) => r.details) && !dataKey) {
                throw toProblem("destinations_unavailable");
            }
            // Full account details: this export is the manual rail (payout:pay only).
            const csvRows = rows.map((r) => ({
                ...r,
                destination:
                    r.details && dataKey
                        ? (JSON.parse(
                              dataKey.decrypt(r.details)
                          ) as DestinationDetails)
                        : null,
            }));
            event.set({ "app.payout.count": rows.length });
            const day = new Date().toISOString().slice(0, 10);
            return c.body(payoutsCsv(csvRows), 200, {
                "Content-Type": "text/csv; charset=utf-8",
                "Content-Disposition": `attachment; filename="approved-payouts-${day}.csv"`,
                "Cache-Control": "no-store",
            });
        }
    );

    app.openapi(
        createRoute({
            method: "get",
            path: "/payouts/{id}",
            operationId: "getPayout",
            summary: "Get a payout",
            tags: [tags.payouts],
            request: { params: idParamSchema },
            responses: {
                200: {
                    description: "The payout.",
                    content: {
                        "application/json": { schema: payoutOutSchema },
                    },
                },
                401: problem(httpDesc.unauthorized),
                404: problem(httpDesc.notFound),
            },
        }),
        async (c) => {
            const { auth, db } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            const { id } = c.req.valid("param");
            event.set({ "app.payout.id": id });
            const payout = await getPayout(db, id);
            if (!payout) {
                throw new Problem(404);
            }
            event.set({
                "app.payout.status": payout.status,
                "app.trading_account.id": payout.tradingAccountId,
            });
            const role = roleOf(session.user);
            const own = payout.userId === session.user.id;
            if (!(own || roleHasPermission(role, "payout", "read"))) {
                throw new Problem(404);
            }
            return c.json(await outOne(db, payout), 200);
        }
    );

    function adminAction(
        action: "approve" | "reject" | "pay",
        permission: "approve" | "reject" | "pay",
        summary: string,
        description: string,
        run: (p: Payouts) => Payouts["approve"]
    ) {
        app.openapi(
            createRoute({
                method: "post",
                path: `/payouts/{id}/${action}`,
                operationId: `${action}Payout`,
                summary,
                tags: [tags.payouts],
                request: {
                    params: idParamSchema,
                    headers: idempotencyHeaderSchema,
                },
                responses: {
                    200: {
                        description,
                        content: {
                            "application/json": { schema: payoutOutSchema },
                        },
                    },
                    401: problem(httpDesc.unauthorized),
                    403: problem(httpDesc.forbidden),
                    404: problem(httpDesc.notFound),
                    409: problem(httpDesc.stateConflict),
                    422: problem(httpDesc.invalid),
                    502: problem(httpDesc.bridgeFailed),
                },
            }),
            async (c) => {
                const { auth, db, payouts } = c.var.scope.cradle;
                const session = await auth.api.getSession({
                    headers: c.req.raw.headers,
                });
                if (!session) {
                    throw new Problem(401);
                }
                if (
                    !roleHasPermission(
                        roleOf(session.user),
                        "payout",
                        permission
                    )
                ) {
                    throw new Problem(403);
                }
                const { id } = c.req.valid("param");
                const { payout } = orProblem(await run(payouts)(id));
                return c.json(await outOne(db, payout), 200);
            }
        );
    }

    adminAction(
        "approve",
        "approve",
        "Approve a payout",
        "Payout approved. Bridge withdrew from the trading account.",
        (p) => p.approve
    );
    adminAction(
        "reject",
        "reject",
        "Reject a payout",
        "Payout rejected. Approved payouts are deposited back.",
        (p) => p.reject
    );
    adminAction(
        "pay",
        "pay",
        "Mark a payout paid",
        "Payout marked paid. Cash sent outside the system.",
        (p) => p.markPaid
    );
}
