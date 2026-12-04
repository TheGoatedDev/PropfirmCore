import { z } from "zod";

const bucket = z.object({ count: z.number(), amount: z.number() });
const statusCounts = z.object({
    active: z.number(),
    passed: z.number(),
    failed: z.number(),
});

export const statsOverviewSchema = z.object({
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

export type StatsOverview = z.infer<typeof statsOverviewSchema>;
