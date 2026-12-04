import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import { roleHasPermission } from "@propfirmcore/access/server";
import type { FirmConfig } from "@propfirmcore/config";
import type { Db } from "@propfirmcore/db";
import type { Auth } from "@/shared/auth.ts";
import { errorSchema, httpDesc } from "@/shared/http.ts";
import { tags } from "@/shared/openapi.ts";
import { roleOf } from "@/shared/session.ts";
import { statsOverview } from "./stats.queries.ts";

const bucket = z.object({ count: z.number(), amount: z.number() });
const statusCounts = z.object({
    active: z.number(),
    passed: z.number(),
    failed: z.number(),
});
const overviewSchema = z.object({
    accounts: statusCounts.extend({
        byProduct: z.array(statusCounts.extend({ productId: z.string() })),
    }),
    payments: z.object({
        pending: bucket,
        paid: bucket,
        failed: bucket,
        canceled: bucket,
    }),
    payouts: z.object({
        pending: bucket,
        approved: bucket,
        rejected: bucket,
        paid: bucket,
    }),
    days: z.array(z.string()),
    fills: z.array(z.number()),
    signups: z.array(z.number()),
    breaches: z.object({
        warn: z.array(z.number()),
        flag: z.array(z.number()),
    }),
});

type Deps = {
    db: Db;
    firm: FirmConfig;
    holder?: { current: FirmConfig };
    auth: Auth;
};

export function mountStats(app: OpenAPIHono, deps: Deps) {
    app.openapi(
        createRoute({
            method: "get",
            path: "/stats/overview",
            tags: [tags.stats],
            responses: {
                200: {
                    description:
                        "Admin home figures. Daily series cover the last 14 trading-clock days in the firm timezone, oldest first.",
                    content: { "application/json": { schema: overviewSchema } },
                },
                401: {
                    description: httpDesc.unauthorized,
                    content: { "application/json": { schema: errorSchema } },
                },
                403: {
                    description: httpDesc.forbidden,
                    content: { "application/json": { schema: errorSchema } },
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
                    "tradingAccount",
                    "list",
                )
            ) {
                return c.json({ error: "forbidden" }, 403);
            }

            const tz = (deps.holder?.current ?? deps.firm).dailyClose.tz;
            return c.json(await statsOverview(deps.db, tz), 200);
        },
    );
}
