import type { OpenAPIHono } from "@hono/zod-openapi";
import { createRoute, z } from "@hono/zod-openapi";
import {
    affiliateMeSchema,
    commissionEntryListSchema,
    earningsSchema,
    referralCodeViewSchema,
    referralListSchema,
} from "@propfirmcore/contracts/affiliates";
import type { AppEnv } from "@/container.ts";
import { orProblem } from "@/shared/errors.ts";
import { httpDesc } from "@/shared/http.ts";
import { tags } from "@/shared/openapi.ts";
import { createdAtListQuerySchema } from "@/shared/pagination.ts";
import { Problem, problem } from "@/shared/problem.ts";

export function mountAffiliates(app: OpenAPIHono<AppEnv>) {
    app.openapi(
        createRoute({
            method: "get",
            path: "/affiliates/me",
            operationId: "getMyAffiliate",
            summary: "Get your Affiliate code",
            tags: [tags.affiliates],
            responses: {
                200: {
                    description: "You are an Affiliate.",
                    content: {
                        "application/json": { schema: affiliateMeSchema },
                    },
                },
                401: problem(httpDesc.unauthorized),
                404: problem(
                    "You have not opted in, or the affiliates module is off."
                ),
            },
        }),
        async (c) => {
            const { auth, affiliates } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            return c.json(orProblem(await affiliates.me(session.user.id)), 200);
        }
    );

    app.openapi(
        createRoute({
            method: "post",
            path: "/affiliates/me",
            operationId: "joinAffiliates",
            summary: "Become an Affiliate",
            description:
                "Makes your referral code. Calling it again returns the same code with 200.",
            tags: [tags.affiliates],
            responses: {
                200: {
                    description: "You were already an Affiliate.",
                    content: {
                        "application/json": { schema: affiliateMeSchema },
                    },
                },
                201: {
                    description: "You are now an Affiliate.",
                    content: {
                        "application/json": { schema: affiliateMeSchema },
                    },
                },
                401: problem(httpDesc.unauthorized),
                404: problem("The affiliates module is off."),
            },
        }),
        async (c) => {
            const { auth, affiliates } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            const { affiliate, created } = orProblem(
                await affiliates.join(session.user.id)
            );
            return created ? c.json(affiliate, 201) : c.json(affiliate, 200);
        }
    );

    app.openapi(
        createRoute({
            method: "get",
            path: "/affiliates/codes/{code}",
            operationId: "getReferralCode",
            summary: "Check a referral code",
            description:
                "Public. 200 when the code would refer a sign-up now. The trader site keeps it for `cookieDays`.",
            tags: [tags.affiliates],
            request: {
                params: z.object({ code: z.string().min(1).max(32) }),
            },
            responses: {
                200: {
                    description: "The code refers sign-ups.",
                    content: {
                        "application/json": { schema: referralCodeViewSchema },
                    },
                },
                404: problem(
                    "No active Affiliate has this code, or the affiliates module is off."
                ),
            },
        }),
        async (c) => {
            const { affiliates } = c.var.scope.cradle;
            const { code } = c.req.valid("param");
            return c.json(orProblem(await affiliates.code(code)), 200);
        }
    );

    app.openapi(
        createRoute({
            method: "get",
            path: "/affiliates/me/referrals",
            operationId: "listMyReferrals",
            summary: "List Users you referred",
            tags: [tags.affiliates],
            request: { query: createdAtListQuerySchema },
            responses: {
                200: {
                    description: "Users who signed up through your code.",
                    content: {
                        "application/json": { schema: referralListSchema },
                    },
                },
                401: problem(httpDesc.unauthorized),
                404: problem(
                    "You have not opted in, or the affiliates module is off."
                ),
                422: problem(httpDesc.invalid),
            },
        }),
        async (c) => {
            const { auth, affiliates } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            return c.json(
                orProblem(
                    await affiliates.referrals(
                        session.user.id,
                        c.req.valid("query")
                    )
                ),
                200
            );
        }
    );

    app.openapi(
        createRoute({
            method: "get",
            path: "/affiliates/me/earnings",
            operationId: "getMyEarnings",
            summary: "Get your Commission totals",
            tags: [tags.affiliates],
            responses: {
                200: {
                    description: "Totals over your Commission ledger.",
                    content: {
                        "application/json": { schema: earningsSchema },
                    },
                },
                401: problem(httpDesc.unauthorized),
                404: problem(
                    "You have not opted in, or the affiliates module is off."
                ),
            },
        }),
        async (c) => {
            const { auth, affiliates } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            return c.json(
                orProblem(await affiliates.earnings(session.user.id)),
                200
            );
        }
    );

    app.openapi(
        createRoute({
            method: "get",
            path: "/affiliates/me/entries",
            operationId: "listMyCommissionEntries",
            summary: "List your Commission ledger",
            tags: [tags.affiliates],
            request: { query: createdAtListQuerySchema },
            responses: {
                200: {
                    description: "Commissions, Clawbacks and Adjustments.",
                    content: {
                        "application/json": {
                            schema: commissionEntryListSchema,
                        },
                    },
                },
                401: problem(httpDesc.unauthorized),
                404: problem(
                    "You have not opted in, or the affiliates module is off."
                ),
                422: problem(httpDesc.invalid),
            },
        }),
        async (c) => {
            const { auth, affiliates } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            return c.json(
                orProblem(
                    await affiliates.entries(
                        session.user.id,
                        c.req.valid("query")
                    )
                ),
                200
            );
        }
    );
}
