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
import { errorSchema, httpDesc } from "@/shared/http.ts";
import { tags } from "@/shared/openapi.ts";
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
                400: {
                    description: httpDesc.badRequest,
                    content: { "application/json": { schema: errorSchema } },
                },
                401: {
                    description: httpDesc.unauthorized,
                    content: { "application/json": { schema: errorSchema } },
                },
                403: {
                    description: httpDesc.forbidden,
                    content: { "application/json": { schema: errorSchema } },
                },
                404: {
                    description: httpDesc.notFound,
                    content: { "application/json": { schema: errorSchema } },
                },
            },
        }),
        async (c) => {
            const session = await deps.auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) return c.json({ error: "unauthorized" }, 401);
            const { id } = c.req.valid("param");
            const { amount } = c.req.valid("json");
            const result = await requestPayout(deps.db, deps.firm, {
                userId: session.user.id,
                tradingAccountId: id,
                amount,
            });
            if (!result.ok) {
                if (result.error === "not found") {
                    return c.json({ error: result.error }, 404);
                }
                if (result.error === "forbidden") {
                    return c.json({ error: result.error }, 403);
                }
                return c.json({ error: result.error }, 400);
            }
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
                401: {
                    description: httpDesc.unauthorized,
                    content: { "application/json": { schema: errorSchema } },
                },
                403: {
                    description: httpDesc.forbidden,
                    content: { "application/json": { schema: errorSchema } },
                },
                404: {
                    description: httpDesc.notFound,
                    content: { "application/json": { schema: errorSchema } },
                },
            },
        }),
        async (c) => {
            const session = await deps.auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) return c.json({ error: "unauthorized" }, 401);
            const { id } = c.req.valid("param");
            const owner = await accountOwner(deps.db, id);
            if (owner === undefined) return c.json({ error: "not found" }, 404);
            const role = roleOf(session.user);
            const own = owner === session.user.id;
            if (
                !own &&
                !roleHasPermission(role, "tradingAccount", "read") &&
                !roleHasPermission(role, "payout", "read")
            ) {
                return c.json({ error: "forbidden" }, 403);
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
                401: {
                    description: httpDesc.unauthorized,
                    content: { "application/json": { schema: errorSchema } },
                },
            },
        }),
        async (c) => {
            const session = await deps.auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) return c.json({ error: "unauthorized" }, 401);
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
                401: {
                    description: httpDesc.unauthorized,
                    content: { "application/json": { schema: errorSchema } },
                },
                403: {
                    description: httpDesc.forbidden,
                    content: { "application/json": { schema: errorSchema } },
                },
                404: {
                    description: httpDesc.notFound,
                    content: { "application/json": { schema: errorSchema } },
                },
            },
        }),
        async (c) => {
            const session = await deps.auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) return c.json({ error: "unauthorized" }, 401);
            const { id } = c.req.valid("param");
            const payout = await getPayout(deps.db, id);
            if (!payout) return c.json({ error: "not found" }, 404);
            const role = roleOf(session.user);
            const own = payout.userId === session.user.id;
            if (!own && !roleHasPermission(role, "payout", "read")) {
                return c.json({ error: "forbidden" }, 403);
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
                    400: {
                        description: httpDesc.badRequest,
                        content: {
                            "application/json": { schema: errorSchema },
                        },
                    },
                    401: {
                        description: httpDesc.unauthorized,
                        content: {
                            "application/json": { schema: errorSchema },
                        },
                    },
                    403: {
                        description: httpDesc.forbidden,
                        content: {
                            "application/json": { schema: errorSchema },
                        },
                    },
                    404: {
                        description: httpDesc.notFound,
                        content: {
                            "application/json": { schema: errorSchema },
                        },
                    },
                },
            }),
            async (c) => {
                const session = await deps.auth.api.getSession({
                    headers: c.req.raw.headers,
                });
                if (!session) return c.json({ error: "unauthorized" }, 401);
                if (
                    !roleHasPermission(
                        roleOf(session.user),
                        "payout",
                        permission,
                    )
                ) {
                    return c.json({ error: "forbidden" }, 403);
                }
                const { id } = c.req.valid("param");
                const result = await run(deps.db, deps.firm, id);
                if (!result.ok) {
                    if (result.error === "not found") {
                        return c.json({ error: result.error }, 404);
                    }
                    return c.json({ error: result.error }, 400);
                }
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
