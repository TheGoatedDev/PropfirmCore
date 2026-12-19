import type { OpenAPIHono } from "@hono/zod-openapi";
import { createRoute } from "@hono/zod-openapi";
import { roleHasPermission } from "@propfirmcore/access/server";
import { statsOverviewSchema } from "@propfirmcore/contracts/stats";
import type { AppEnv } from "@/container.ts";
import { httpDesc } from "@/shared/http.ts";
import { tags } from "@/shared/openapi.ts";
import { Problem, problem } from "@/shared/problem.ts";
import { roleOf } from "@/shared/session.ts";
export function mountStats(app: OpenAPIHono<AppEnv>) {
    app.openapi(
        createRoute({
            method: "get",
            path: "/stats",
            operationId: "getStatsOverview",
            summary: "Get the admin home figures",
            tags: [tags.stats],
            responses: {
                200: {
                    description:
                        "Admin home figures. Daily series cover the last 14 trading-clock days in the firm timezone, oldest first.",
                    content: {
                        "application/json": { schema: statsOverviewSchema },
                    },
                },
                401: problem(httpDesc.unauthorized),
                403: problem(httpDesc.forbidden),
            },
        }),
        async (c) => {
            const { auth, stats } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            if (
                !roleHasPermission(
                    roleOf(session.user),
                    "tradingAccount",
                    "list"
                )
            ) {
                throw new Problem(403);
            }

            return c.json(await stats.overview(), 200);
        }
    );
}
