import type { OpenAPIHono } from "@hono/zod-openapi";
import { createRoute } from "@hono/zod-openapi";
import { affiliateMeSchema } from "@propfirmcore/contracts/affiliates";
import type { AppEnv } from "@/container.ts";
import { orProblem } from "@/shared/errors.ts";
import { httpDesc } from "@/shared/http.ts";
import { tags } from "@/shared/openapi.ts";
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
}
