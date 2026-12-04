import { createRoute, type OpenAPIHono } from "@hono/zod-openapi";
import { roleHasPermission } from "@propfirmcore/access/server";
import { toMinor } from "@propfirmcore/contracts/shared";
import { statsOverviewSchema } from "@propfirmcore/contracts/stats";
import type { AppEnv } from "@/container.ts";
import { httpDesc } from "@/shared/http.ts";
import { tags } from "@/shared/openapi.ts";
import { Problem, problem } from "@/shared/problem.ts";
import { roleOf } from "@/shared/session.ts";
import { statsOverview } from "./stats.queries.ts";
export function mountStats(app: OpenAPIHono<AppEnv>) {
    app.openapi(
        createRoute({
            method: "get",
            path: "/stats/overview",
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
            const { auth, firm, db } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) throw new Problem(401);
            if (
                !roleHasPermission(
                    roleOf(session.user),
                    "tradingAccount",
                    "list",
                )
            ) {
                throw new Problem(403);
            }

            const stats = await statsOverview(db, firm.dailyClose.tz);
            const currency = firm.checkout.currency;
            const minor = <K extends string>(
                buckets: Record<K, { count: number; amount: number }>,
            ) => {
                const out = { ...buckets };
                for (const k of Object.keys(out) as K[]) {
                    out[k] = {
                        ...out[k],
                        amount: toMinor(out[k].amount, currency),
                    };
                }
                return out;
            };
            return c.json(
                {
                    ...stats,
                    currency: currency.toUpperCase(),
                    payments: minor(stats.payments),
                    payouts: minor(stats.payouts),
                },
                200,
            );
        },
    );
}
