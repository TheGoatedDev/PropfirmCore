import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import { roleHasPermission } from "@propfirmcore/access/server";
import type { FirmConfig } from "@propfirmcore/contracts/firm";
import {
    payoutSchema,
    requestPayoutBodySchema,
} from "@propfirmcore/contracts/payouts";
import { idParamSchema } from "@propfirmcore/contracts/shared";
import type { Db } from "@propfirmcore/db";
import type { Auth } from "@/shared/auth.ts";
import { httpDesc } from "@/shared/http.ts";
import { tags } from "@/shared/openapi.ts";
import { Problem, problem, serviceProblem } from "@/shared/problem.ts";
import { roleOf } from "@/shared/session.ts";
import { approvePayout } from "./approve-payout.ts";
import { markPayoutPaid } from "./mark-payout-paid.ts";
import {
    accountOwner,
    getPayout,
    listPayouts,
    loadOpen,
} from "./payouts.repo.ts";
import { rejectPayout } from "./reject-payout.ts";
import { requestPayout } from "./request-payout.ts";

type Deps = { db: Db; firm: FirmConfig; auth: Auth };

export function mountPayouts(app: OpenAPIHono, deps: Deps) {
    app.openapi(
        createRoute({
            method: "post",
            path: "/trading-accounts/{id}/payouts",
            tags: [tags.payouts],
            request: {
                params: idParamSchema,
                body: {
                    content: {
                        "application/json": { schema: requestPayoutBodySchema },
                    },
                    required: true,
                },
            },
            responses: {
                200: {
                    description: "Payout requested. Status is pending.",
                    content: {
                        "application/json": { schema: payoutSchema },
                    },
                },
                400: problem(httpDesc.badRequest),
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
            const { amount } = c.req.valid("json");
            const result = await requestPayout(deps.db, deps.firm, {
                userId: session.user.id,
                tradingAccountId: id,
                amount,
            });
            if (!result.ok) throw serviceProblem(result.error);
            return c.json(result.payout, 200);
        },
    );

    app.openapi(
        createRoute({
            method: "get",
            path: "/trading-accounts/{id}/payouts",
            tags: [tags.payouts],
            request: { params: idParamSchema },
            responses: {
                200: {
                    description: "Payouts on this trading account.",
                    content: {
                        "application/json": { schema: z.array(payoutSchema) },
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
            const rows = await loadOpen(deps.db, id);
            return c.json(rows, 200);
        },
    );

    app.openapi(
        createRoute({
            method: "get",
            path: "/payouts",
            tags: [tags.payouts],
            responses: {
                200: {
                    description: "Payouts you can see.",
                    content: {
                        "application/json": { schema: z.array(payoutSchema) },
                    },
                },
                401: problem(httpDesc.unauthorized),
            },
        }),
        async (c) => {
            const session = await deps.auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) throw new Problem(401);
            const role = roleOf(session.user);
            const rows = await listPayouts(
                deps.db,
                roleHasPermission(role, "payout", "list")
                    ? undefined
                    : session.user.id,
            );
            return c.json(rows, 200);
        },
    );

    app.openapi(
        createRoute({
            method: "get",
            path: "/payouts/{id}",
            tags: [tags.payouts],
            request: { params: idParamSchema },
            responses: {
                200: {
                    description: "The payout.",
                    content: { "application/json": { schema: payoutSchema } },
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
            return c.json(payout, 200);
        },
    );

    function adminAction(
        action: "approve" | "reject" | "pay",
        permission: "approve" | "reject" | "pay",
        description: string,
        run: typeof approvePayout,
    ) {
        app.openapi(
            createRoute({
                method: "post",
                path: `/payouts/{id}/${action}`,
                tags: [tags.payouts],
                request: { params: idParamSchema },
                responses: {
                    200: {
                        description,
                        content: {
                            "application/json": { schema: payoutSchema },
                        },
                    },
                    400: problem(httpDesc.badRequest),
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
                return c.json(result.payout, 200);
            },
        );
    }

    adminAction(
        "approve",
        "approve",
        "Payout approved. Bridge withdrew from the trading account.",
        approvePayout,
    );
    adminAction(
        "reject",
        "reject",
        "Payout rejected. Approved payouts are deposited back.",
        rejectPayout,
    );
    adminAction(
        "pay",
        "pay",
        "Payout marked paid. Cash sent outside the system.",
        markPayoutPaid,
    );
}
