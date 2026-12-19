import type { OpenAPIHono } from "@hono/zod-openapi";
import { createRoute } from "@hono/zod-openapi";
import { roleHasPermission } from "@propfirmcore/access/server";
import { productListSchema, productToWire } from "@propfirmcore/contracts/firm";
import { snapshotToWire } from "@propfirmcore/contracts/ingest";
import type { KycAdminView } from "@propfirmcore/contracts/kyc";
import { idParamSchema } from "@propfirmcore/contracts/shared";
import {
    fillListSchema,
    ruleBreachListSchema,
    snapshotListSchema,
    tradingAccountListSchema,
    tradingAccountOutSchema,
    tradingAccountToWire,
    tradingAccountWireSchema,
    userTradingAccountListSchema,
} from "@propfirmcore/contracts/trading-accounts";
import { event } from "@propfirmcore/telemetry";
import type { AppEnv, Cradle } from "@/container.ts";
import { orProblem } from "@/shared/errors.ts";
import { httpDesc } from "@/shared/http.ts";
import { tags } from "@/shared/openapi.ts";
import {
    cursorQuerySchema,
    listTradingAccountsQuerySchema,
    listUserTradingAccountsQuerySchema,
    pageOf,
} from "@/shared/pagination.ts";
import { Problem, problem } from "@/shared/problem.ts";
import { actorOf } from "@/shared/session.ts";
import {
    getById,
    kycByUserIds,
    listAccounts,
    listBreaches,
    listFills,
    listSnapshots,
    listUserAccounts,
} from "./trading-accounts.queries.ts";

/** The host Brand's Product ids: a trader sees only accounts on these. */
function brandProductIds({ brand, firm }: Pick<Cradle, "brand" | "firm">) {
    return firm.products.filter((p) => p.brandId === brand.id).map((p) => p.id);
}

function canRead(
    who: { id: string; role: string },
    account: { userId: string; productId: string },
    ofBrand: string[]
) {
    if (roleHasPermission(who.role, "tradingAccount", "read")) {
        return true;
    }
    return account.userId === who.id && ofBrand.includes(account.productId);
}

function kycFields(k: KycAdminView | undefined) {
    return k ? { kycVerified: k.kycStatus === "verified", kyc: k } : {};
}

function canSeeKyc(role: string) {
    return roleHasPermission(role, "kyc", "write");
}

export function mountTradingAccounts(app: OpenAPIHono<AppEnv>) {
    app.openapi(
        createRoute({
            method: "get",
            path: "/products",
            operationId: "listProducts",
            summary: "List products",
            tags: [tags.products],
            request: { query: cursorQuerySchema },
            responses: {
                200: {
                    description: "Products the Brand on this host sells.",
                    content: {
                        "application/json": { schema: productListSchema },
                    },
                },
                401: problem(httpDesc.unauthorized),
                422: problem(httpDesc.invalid),
            },
        }),
        async (c) => {
            const { auth, brand, firm } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            const ofBrand = firm.products.filter((p) => p.brandId === brand.id);
            const products = ofBrand.map((p) => ({
                ...productToWire(p, firm.checkout.currency),
                currency: firm.checkout.currency.toUpperCase(),
                brokers: p.brokers.map((id) => ({
                    id,
                    name: firm.brokers.find((b) => b.id === id)?.name ?? id,
                })),
            }));
            return c.json(
                pageOf(products, c.req.valid("query"), (p) => p.id),
                200
            );
        }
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
            const { auth, brand, db, firm } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            const query = c.req.valid("query");
            const who = actorOf(session.user);
            const listed = await listAccounts(db, {
                who,
                ...query,
                // A trader's own list shows this host's Brand; Staff see all.
                ownProductIds: brandProductIds({ brand, firm }),
            });
            event.set({ "app.trading_account.count": listed.data.length });
            const wire = (a: (typeof listed.data)[number]) =>
                tradingAccountToWire(a, firm.checkout.currency);
            if (!canSeeKyc(who.role)) {
                return c.json({ ...listed, data: listed.data.map(wire) }, 200);
            }
            const kyc = await kycByUserIds(
                db,
                listed.data.map((a) => a.userId)
            );
            return c.json(
                {
                    data: listed.data.map((a) => ({
                        ...wire(a),
                        ...kycFields(kyc.get(a.userId)),
                    })),
                    total: listed.total,
                },
                200
            );
        }
    );

    app.openapi(
        createRoute({
            method: "get",
            path: "/users/{id}/trading-accounts",
            operationId: "listUserTradingAccounts",
            summary: "List a user's trading accounts",
            description:
                "Cursor list for one user: traders list their own. GET /trading-accounts is the admin table.",
            tags: [tags.tradingAccounts],
            request: {
                params: idParamSchema,
                query: listUserTradingAccountsQuerySchema,
            },
            responses: {
                200: {
                    description: "The user's trading accounts, by id.",
                    content: {
                        "application/json": {
                            schema: userTradingAccountListSchema,
                        },
                    },
                },
                401: problem(httpDesc.unauthorized),
                404: problem(httpDesc.notFound),
                422: problem(httpDesc.invalid),
            },
        }),
        async (c) => {
            const { auth, brand, db, firm } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            const { id } = c.req.valid("param");
            event.set({ "app.target_user.id": id });
            const who = actorOf(session.user);
            if (
                who.id !== id &&
                !roleHasPermission(who.role, "tradingAccount", "read")
            ) {
                throw new Problem(404);
            }
            // A trader's own list shows this host's Brand; Staff see all.
            const ofBrand = roleHasPermission(
                who.role,
                "tradingAccount",
                "list"
            )
                ? undefined
                : brandProductIds({ brand, firm });
            const page = await listUserAccounts(
                db,
                id,
                c.req.valid("query"),
                ofBrand
            );
            event.set({ "app.trading_account.count": page.data.length });
            return c.json(
                {
                    nextCursor: page.nextCursor,
                    data: page.data.map((a) =>
                        tradingAccountToWire(a, firm.checkout.currency)
                    ),
                },
                200
            );
        }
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
                404: problem(httpDesc.notFound),
            },
        }),
        async (c) => {
            const { auth, db, firm } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            const account = await getById(db, c.req.valid("param").id);
            event.set({ "app.trading_account.id": c.req.valid("param").id });
            if (!account) {
                throw new Problem(404);
            }
            const who = actorOf(session.user);
            if (!canRead(who, account, brandProductIds(c.var.scope.cradle))) {
                throw new Problem(404);
            }
            const wire = tradingAccountToWire(account, firm.checkout.currency);
            if (!canSeeKyc(who.role)) {
                return c.json(wire, 200);
            }
            const kyc = await kycByUserIds(db, [account.userId]);
            return c.json(
                { ...wire, ...kycFields(kyc.get(account.userId)) },
                200
            );
        }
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
            event.set({ "app.trading_account.id": id });
            const account = await getById(db, id);
            if (!account) {
                throw new Problem(404);
            }
            if (
                !canRead(
                    actorOf(session.user),
                    account,
                    brandProductIds(c.var.scope.cradle)
                )
            ) {
                throw new Problem(404);
            }
            const page = await listFills(db, id, c.req.valid("query"));
            event.set({ "app.fill.count": page.data.length });
            return c.json(
                {
                    ...page,
                    data: page.data.map((f) => ({
                        ...f,
                        currency: f.currency.toUpperCase(),
                    })),
                },
                200
            );
        }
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
                404: problem(httpDesc.notFound),
            },
        }),
        async (c) => {
            const { auth, db, firm } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            const { id } = c.req.valid("param");
            event.set({ "app.trading_account.id": id });
            const account = await getById(db, id);
            if (!account) {
                throw new Problem(404);
            }
            if (
                !canRead(
                    actorOf(session.user),
                    account,
                    brandProductIds(c.var.scope.cradle)
                )
            ) {
                throw new Problem(404);
            }
            const page = await listSnapshots(db, id, c.req.valid("query"));
            event.set({ "app.snapshot.count": page.data.length });
            return c.json(
                {
                    ...page,
                    data: page.data.map((s) =>
                        snapshotToWire(s, firm.checkout.currency)
                    ),
                },
                200
            );
        }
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
                        "application/json": {
                            schema: tradingAccountWireSchema,
                        },
                    },
                },
                401: problem(httpDesc.unauthorized),
                403: problem(httpDesc.forbidden),
                404: problem(httpDesc.notFound),
                409: problem(httpDesc.statusConflict),
            },
        }),
        async (c) => {
            const { auth, tradingAccounts, firm } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            if (
                !roleHasPermission(
                    actorOf(session.user).role,
                    "tradingAccount",
                    "fail"
                )
            ) {
                throw new Problem(403);
            }
            const account = orProblem(
                await tradingAccounts.fail(c.req.valid("param").id)
            );
            return c.json(
                tradingAccountToWire(account, firm.checkout.currency),
                200
            );
        }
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
                        "application/json": {
                            schema: tradingAccountWireSchema,
                        },
                    },
                },
                401: problem(httpDesc.unauthorized),
                403: problem(httpDesc.forbidden),
                404: problem(httpDesc.notFound),
                409: problem(httpDesc.statusConflict),
            },
        }),
        async (c) => {
            const { auth, tradingAccounts, firm } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            if (
                !roleHasPermission(
                    actorOf(session.user).role,
                    "tradingAccount",
                    "reactivate"
                )
            ) {
                throw new Problem(403);
            }
            const account = orProblem(
                await tradingAccounts.reactivate(c.req.valid("param").id)
            );
            return c.json(
                tradingAccountToWire(account, firm.checkout.currency),
                200
            );
        }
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
                        "application/json": {
                            schema: tradingAccountWireSchema,
                        },
                    },
                },
                401: problem(httpDesc.unauthorized),
                403: problem(httpDesc.forbidden),
                404: problem(httpDesc.notFound),
            },
        }),
        async (c) => {
            const { auth, tradingAccounts, firm } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            if (
                !roleHasPermission(
                    actorOf(session.user).role,
                    "tradingAccount",
                    "pass"
                )
            ) {
                throw new Problem(403);
            }
            const account = orProblem(
                await tradingAccounts.pass(c.req.valid("param").id)
            );
            return c.json(
                tradingAccountToWire(account, firm.checkout.currency),
                200
            );
        }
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
            const account = await getById(db, c.req.valid("param").id);
            event.set({ "app.trading_account.id": c.req.valid("param").id });
            if (!account) {
                throw new Problem(404);
            }
            const who = actorOf(session.user);
            if (!canRead(who, account, brandProductIds(c.var.scope.cradle))) {
                throw new Problem(404);
            }
            const staff = roleHasPermission(who.role, "tradingAccount", "read");
            const page = await listBreaches(
                db,
                account.id,
                staff,
                c.req.valid("query")
            );
            event.set({ "app.trading_account.breach_count": page.data.length });
            return c.json(
                {
                    nextCursor: page.nextCursor,
                    data: page.data.map((r) => ({
                        phaseIndex: r.phaseIndex,
                        ruleId: r.ruleId,
                        severity: r.severity,
                        subjectId: r.subjectId,
                        positionId: r.positionId,
                        ts: new Date(r.ts).toISOString(),
                    })),
                },
                200
            );
        }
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
                        "application/json": {
                            schema: tradingAccountWireSchema,
                        },
                    },
                },
                401: problem(httpDesc.unauthorized),
                403: problem(httpDesc.forbidden),
                404: problem(httpDesc.notFound),
            },
        }),
        async (c) => {
            const { auth, tradingAccounts, firm } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            if (
                !roleHasPermission(
                    actorOf(session.user).role,
                    "tradingAccount",
                    "resync"
                )
            ) {
                throw new Problem(403);
            }
            const next = orProblem(
                await tradingAccounts.resyncRuleset(c.req.valid("param").id)
            );
            return c.json(
                tradingAccountToWire(next, firm.checkout.currency),
                200
            );
        }
    );
}
