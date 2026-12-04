import { createRoute, type OpenAPIHono } from "@hono/zod-openapi";
import { roleHasPermission } from "@propfirmcore/access/server";
import type { FirmConfig } from "@propfirmcore/contracts/firm";
import {
    type Payout,
    type PayoutOut,
    payoutListSchema,
    payoutOutSchema,
    requestPayoutBodySchema,
} from "@propfirmcore/contracts/payouts";
import {
    cursorQuerySchema,
    fromMinor,
    idParamSchema,
    toMinor,
} from "@propfirmcore/contracts/shared";
import type { Db } from "@propfirmcore/db";
import type { Auth } from "@/shared/auth.ts";
import { httpDesc, locationHeader, v1Path } from "@/shared/http.ts";
import { idempotencyHeaderSchema } from "@/shared/idempotency.ts";
import { tags } from "@/shared/openapi.ts";
import { Problem, problem, serviceProblem } from "@/shared/problem.ts";
import { roleOf } from "@/shared/session.ts";
import { approvePayout } from "./approve-payout.ts";
import { markPayoutPaid } from "./mark-payout-paid.ts";
import { accountOwner, getPayout, listPayouts } from "./payouts.repo.ts";
import { rejectPayout } from "./reject-payout.ts";
import { requestPayout } from "./request-payout.ts";

/** Money on the wire is integer minor units with an upper-case ISO code. */
function payoutOut(p: Payout): PayoutOut {
    return {
        ...p,
        amount: toMinor(p.amount, p.currency),
        currency: p.currency.toUpperCase(),
    };
}

type Deps = { db: Db; firm: FirmConfig; auth: Auth };

export function mountPayouts(app: OpenAPIHono, deps: Deps) {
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
            const session = await deps.auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) throw new Problem(401);
            const { id } = c.req.valid("param");
            const { amount } = c.req.valid("json");
            const result = await requestPayout(deps.db, deps.firm, {
                userId: session.user.id,
                tradingAccountId: id,
                amount: fromMinor(amount, deps.firm.checkout.currency),
            });
            if (!result.ok) throw serviceProblem(result.error);
            c.header("Location", v1Path(`/payouts/${result.payout.id}`));
            return c.json(payoutOut(result.payout), 201);
        },
    );

    app.openapi(
        createRoute({
            method: "get",
            path: "/trading-accounts/{id}/payouts",
            operationId: "listTradingAccountPayouts",
            summary: "List a trading account's payouts",
            tags: [tags.payouts],
            request: { params: idParamSchema, query: cursorQuerySchema },
            responses: {
                200: {
                    description: "Payouts on this trading account, by id.",
                    content: {
                        "application/json": { schema: payoutListSchema },
                    },
                },
                401: problem(httpDesc.unauthorized),
                403: problem(httpDesc.forbidden),
                404: problem(httpDesc.notFound),
                422: problem(httpDesc.invalid),
            },
        }),
        async (c) => {
            const session = await deps.auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) throw new Problem(401);
            const { id } = c.req.valid("param");
            const owner = await accountOwner(deps.db, id);
            if (owner === undefined) throw new Problem(404);
            const role = roleOf(session.user);
            const own = owner === session.user.id;
            if (
                !own &&
                !roleHasPermission(role, "tradingAccount", "read") &&
                !roleHasPermission(role, "payout", "read")
            ) {
                throw new Problem(403);
            }
            const page = await listPayouts(
                deps.db,
                { tradingAccountId: id },
                c.req.valid("query"),
            );
            return c.json({ ...page, data: page.data.map(payoutOut) }, 200);
        },
    );

    app.openapi(
        createRoute({
            method: "get",
            path: "/payouts",
            operationId: "listPayouts",
            summary: "List payouts",
            tags: [tags.payouts],
            request: { query: cursorQuerySchema },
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
            const session = await deps.auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) throw new Problem(401);
            const role = roleOf(session.user);
            const page = await listPayouts(
                deps.db,
                roleHasPermission(role, "payout", "list")
                    ? {}
                    : { userId: session.user.id },
                c.req.valid("query"),
            );
            return c.json({ ...page, data: page.data.map(payoutOut) }, 200);
        },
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
                403: problem(httpDesc.forbidden),
                404: problem(httpDesc.notFound),
            },
        }),
        async (c) => {
            const session = await deps.auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) throw new Problem(401);
            const { id } = c.req.valid("param");
            const payout = await getPayout(deps.db, id);
            if (!payout) throw new Problem(404);
            const role = roleOf(session.user);
            const own = payout.userId === session.user.id;
            if (!own && !roleHasPermission(role, "payout", "read")) {
                throw new Problem(403);
            }
            return c.json(payoutOut(payout), 200);
        },
    );

    function adminAction(
        action: "approve" | "reject" | "pay",
        permission: "approve" | "reject" | "pay",
        summary: string,
        description: string,
        run: typeof approvePayout,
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
                const session = await deps.auth.api.getSession({
                    headers: c.req.raw.headers,
                });
                if (!session) throw new Problem(401);
                if (
                    !roleHasPermission(
                        roleOf(session.user),
                        "payout",
                        permission,
                    )
                ) {
                    throw new Problem(403);
                }
                const { id } = c.req.valid("param");
                const result = await run(deps.db, deps.firm, id);
                if (!result.ok) throw serviceProblem(result.error);
                return c.json(payoutOut(result.payout), 200);
            },
        );
    }

    adminAction(
        "approve",
        "approve",
        "Approve a payout",
        "Payout approved. Bridge withdrew from the trading account.",
        approvePayout,
    );
    adminAction(
        "reject",
        "reject",
        "Reject a payout",
        "Payout rejected. Approved payouts are deposited back.",
        rejectPayout,
    );
    adminAction(
        "pay",
        "pay",
        "Mark a payout paid",
        "Payout marked paid. Cash sent outside the system.",
        markPayoutPaid,
    );
}
