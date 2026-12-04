import { z } from "zod";
import { currencyCodeSchema, minorUnitsSchema } from "../shared/index.ts";

const bucket = z.object({
    count: z.number().int(),
    amount: minorUnitsSchema,
});
const statusCounts = z.object({
    active: z.number(),
    passed: z.number(),
    failed: z.number(),
});

export const statsOverviewSchema = z.object({
    currency: currencyCodeSchema,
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
    days: z.array(z.iso.date()),
    fills: z.array(z.number()),
    signups: z.array(z.number()),
    breaches: z.object({
        warn: z.array(z.number()),
        flag: z.array(z.number()),
    }),
});

export type StatsOverview = z.infer<typeof statsOverviewSchema>;
