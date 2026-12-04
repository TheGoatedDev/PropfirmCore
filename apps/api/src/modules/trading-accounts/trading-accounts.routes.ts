import { createRoute, type OpenAPIHono } from "@hono/zod-openapi";
import { roleHasPermission } from "@propfirmcore/access/server";
import type { FirmConfig } from "@propfirmcore/contracts/firm";
import { productListSchema } from "@propfirmcore/contracts/firm";
import {
    cursorQuerySchema,
    idParamSchema,
} from "@propfirmcore/contracts/shared";
import {
    fillListSchema,
    listTradingAccountsQuerySchema,
    ruleBreachListSchema,
    snapshotListSchema,
    tradingAccountListSchema,
    tradingAccountOutSchema,
    tradingAccountSchema,
} from "@propfirmcore/contracts/trading-accounts";
import type { Db } from "@propfirmcore/db";
import type { Auth } from "@/shared/auth.ts";
import { httpDesc } from "@/shared/http.ts";
import { tags } from "@/shared/openapi.ts";
import { Problem, problem, serviceProblem } from "@/shared/problem.ts";
import { actorOf } from "@/shared/session.ts";
import {
    forceFailAccount,
    forcePassAccount,
    reactivateAccount,
    resyncAccountRuleset,
} from "./change-status.ts";
import {
    getById,
    kycByUserIds,
    listAccounts,
    listBreaches,
    listFills,
    listSnapshots,
} from "./trading-accounts.queries.ts";

type Deps = { db: Db; firm: FirmConfig; auth: Auth };

function canRead(
    who: { id: string; role: string },
    account: { userId: string },
) {
    if (account.userId === who.id) return true;
    return roleHasPermission(who.role, "tradingAccount", "read");
}

function canSeeKyc(role: string) {
    return roleHasPermission(role, "kyc", "write");
}

export function mountTradingAccounts(app: OpenAPIHono, deps: Deps) {
    app.openapi(
        createRoute({
            method: "get",
            path: "/products",
            operationId: "listProducts",
            summary: "List products",
            tags: [tags.products],
            responses: {
                200: {
                    description:
                        "Challenge products this firm sells, in one page.",
                    content: {
                        "application/json": { schema: productListSchema },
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
            // shortcut: products come from Firm config and are few, so one page.
            return c.json(
                {
                    data: deps.firm.products.map((p) => ({
                        ...p,
                        currency: deps.firm.checkout.currency.toUpperCase(),
                        brokers: p.brokers.map((id) => ({
                            id,
                            name:
                                deps.firm.brokers.find((b) => b.id === id)
                                    ?.name ?? id,
                        })),
                    })),
                    nextCursor: null,
                },
                200,
            );
        },
    );

    app.openapi(
        createRoute({
            method: "get",
            path: "/trading-accounts",
            operationId: "listTradingAccounts",
            summary: "List trading accounts",
            tags: [tags.tradingAccounts],
            request: { query: listTradingAccountsQuerySchema },
            responses: {
                200: {
                    description: "Trading accounts you can see.",
                    content: {
                        "application/json": {
                            schema: tradingAccountListSchema,
                        },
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
            const query = c.req.valid("query");
            const who = actorOf(session.user);
            const listed = await listAccounts(deps.db, {
                who,
                ...query,
            });
            if (!canSeeKyc(who.role)) return c.json(listed, 200);
            const kyc = await kycByUserIds(
                deps.db,
                listed.data.map((a) => a.userId),
            );
            return c.json(
                {
                    data: listed.data.map((a) => ({
                        ...a,
                        kycVerified: kyc.get(a.userId) ?? false,
                    })),
                    total: listed.total,
                },
                200,
            );
        },
    );

    app.openapi(
        createRoute({
            method: "get",
            path: "/trading-accounts/{id}",
            operationId: "getTradingAccount",
            summary: "Get a trading account",
            tags: [tags.tradingAccounts],
            request: { params: idParamSchema },
            responses: {
                200: {
                    description: "The trading account.",
                    content: {
                        "application/json": { schema: tradingAccountOutSchema },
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
            const account = await getById(deps.db, c.req.valid("param").id);
            if (!account) throw new Problem(404);
            const who = actorOf(session.user);
            if (!canRead(who, account)) {
                throw new Problem(403);
            }
            if (!canSeeKyc(who.role)) return c.json(account, 200);
            const kyc = await kycByUserIds(deps.db, [account.userId]);
            return c.json(
                { ...account, kycVerified: kyc.get(account.userId) ?? false },
                200,
            );
        },
    );

    app.openapi(
        createRoute({
            method: "get",
            path: "/trading-accounts/{id}/fills",
            operationId: "listTradingAccountFills",
            summary: "List a trading account's fills",
            tags: [tags.tradingAccounts],
            request: { params: idParamSchema, query: cursorQuerySchema },
            responses: {
                200: {
                    description: "Fills on this trading account, oldest first.",
                    content: {
                        "application/json": { schema: fillListSchema },
                    },
                },
                422: problem(httpDesc.invalid),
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
            const account = await getById(deps.db, id);
            if (!account) throw new Problem(404);
            if (!canRead(actorOf(session.user), account)) {
                throw new Problem(403);
            }
            const page = await listFills(deps.db, id, c.req.valid("query"));
            return c.json(page, 200);
        },
    );

    app.openapi(
        createRoute({
            method: "get",
            path: "/trading-accounts/{id}/snapshots",
            operationId: "listTradingAccountSnapshots",
            summary: "List a trading account's equity snapshots",
            tags: [tags.tradingAccounts],
            request: { params: idParamSchema, query: cursorQuerySchema },
            responses: {
                200: {
                    description:
                        "Equity snapshots on this trading account, oldest first.",
                    content: {
                        "application/json": { schema: snapshotListSchema },
                    },
                },
                422: problem(httpDesc.invalid),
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
            const account = await getById(deps.db, id);
            if (!account) throw new Problem(404);
            if (!canRead(actorOf(session.user), account)) {
                throw new Problem(403);
            }
            const page = await listSnapshots(deps.db, id, c.req.valid("query"));
            return c.json(page, 200);
        },
    );

    app.openapi(
        createRoute({
            method: "post",
            path: "/trading-accounts/{id}/fail",
            operationId: "failTradingAccount",
            summary: "Force-fail a trading account",
            tags: [tags.tradingAccounts],
            request: { params: idParamSchema },
            responses: {
                200: {
                    description: "The trading account is now failed.",
                    content: {
                        "application/json": { schema: tradingAccountSchema },
                    },
                },
                401: problem(httpDesc.unauthorized),
                403: problem(httpDesc.forbidden),
                404: problem(httpDesc.notFound),
                409: problem(httpDesc.statusConflict),
            },
        }),
        async (c) => {
            const session = await deps.auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) throw new Problem(401);
            if (
                !roleHasPermission(
                    actorOf(session.user).role,
                    "tradingAccount",
                    "fail",
                )
            ) {
                throw new Problem(403);
            }
            const result = await forceFailAccount(
                deps.db,
                c.req.valid("param").id,
            );
            if (!result.ok) {
                throw serviceProblem(
                    result.error,
                    result.error === "not found"
                        ? undefined
                        : "Only an active trading account can be failed.",
                );
            }
            return c.json(result.account, 200);
        },
    );

    app.openapi(
        createRoute({
            method: "post",
            path: "/trading-accounts/{id}/reactivate",
            operationId: "reactivateTradingAccount",
            summary: "Reactivate a failed trading account",
            tags: [tags.tradingAccounts],
            description:
                "Admin override: a failed trading account goes back to active on the same phase and book. Rules apply again on the next settle.",
            request: { params: idParamSchema },
            responses: {
                200: {
                    description: "The trading account is active again.",
                    content: {
                        "application/json": { schema: tradingAccountSchema },
                    },
                },
                401: problem(httpDesc.unauthorized),
                403: problem(httpDesc.forbidden),
                404: problem(httpDesc.notFound),
                409: problem(httpDesc.statusConflict),
            },
        }),
        async (c) => {
            const session = await deps.auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) throw new Problem(401);
            if (
                !roleHasPermission(
                    actorOf(session.user).role,
                    "tradingAccount",
                    "reactivate",
                )
            ) {
                throw new Problem(403);
            }
            const result = await reactivateAccount(
                deps.db,
                c.req.valid("param").id,
            );
            if (!result.ok) {
                throw serviceProblem(
                    result.error,
                    result.error === "not found"
                        ? undefined
                        : "Only a failed trading account can be reactivated.",
                );
            }
            return c.json(result.account, 200);
        },
    );

    app.openapi(
        createRoute({
            method: "post",
            path: "/trading-accounts/{id}/pass",
            operationId: "passTradingAccount",
            summary: "Force-pass a trading account",
            tags: [tags.tradingAccounts],
            request: { params: idParamSchema },
            responses: {
                200: {
                    description: "The trading account is now passed.",
                    content: {
                        "application/json": { schema: tradingAccountSchema },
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
            if (
                !roleHasPermission(
                    actorOf(session.user).role,
                    "tradingAccount",
                    "pass",
                )
            ) {
                throw new Problem(403);
            }
            const account = await forcePassAccount(
                deps.db,
                c.req.valid("param").id,
            );
            if (!account) throw new Problem(404);
            return c.json(account, 200);
        },
    );

    app.openapi(
        createRoute({
            method: "get",
            path: "/trading-accounts/{id}/breaches",
            operationId: "listTradingAccountBreaches",
            summary: "List a trading account's rule breaches",
            tags: [tags.tradingAccounts],
            request: { params: idParamSchema, query: cursorQuerySchema },
            responses: {
                200: {
                    description:
                        "Rule breaches on this trading account, oldest first.",
                    content: {
                        "application/json": { schema: ruleBreachListSchema },
                    },
                },
                422: problem(httpDesc.invalid),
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
            const account = await getById(deps.db, c.req.valid("param").id);
            if (!account) throw new Problem(404);
            const who = actorOf(session.user);
            if (!canRead(who, account)) {
                throw new Problem(403);
            }
            const staff = roleHasPermission(who.role, "tradingAccount", "read");
            const page = await listBreaches(
                deps.db,
                account.id,
                staff,
                c.req.valid("query"),
            );
            return c.json(
                {
                    nextCursor: page.nextCursor,
                    data: page.data.map((r) => ({
                        phaseIndex: r.phaseIndex,
                        ruleId: r.ruleId,
                        severity: r.severity,
                        subjectId: r.subjectId,
                        positionId: r.positionId,
                        ts: r.ts,
                    })),
                },
                200,
            );
        },
    );

    app.openapi(
        createRoute({
            method: "post",
            path: "/trading-accounts/{id}/resync-ruleset",
            operationId: "resyncTradingAccountRuleset",
            summary: "Re-pin a trading account's ruleset",
            tags: [tags.tradingAccounts],
            request: { params: idParamSchema },
            responses: {
                200: {
                    description:
                        "Pinned ruleset replaced from the current product phase.",
                    content: {
                        "application/json": { schema: tradingAccountSchema },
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
            if (
                !roleHasPermission(
                    actorOf(session.user).role,
                    "tradingAccount",
                    "resync",
                )
            ) {
                throw new Problem(403);
            }
            const account = await getById(deps.db, c.req.valid("param").id);
            if (!account) throw new Problem(404);
            const product = deps.firm.products.find(
                (p) => p.id === account.productId,
            );
            if (!product) throw new Problem(404);
            const next = await resyncAccountRuleset(
                deps.db,
                account.id,
                product,
            );
            if (!next) throw new Problem(404);
            return c.json(next, 200);
        },
    );
}
