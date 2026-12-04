import { z } from "zod";
import { rulesetSchema } from "../firm/index.ts";

export const tradingAccountStatuses = ["active", "passed", "failed"] as const;
export const tradingAccountStatusSchema = z.enum(tradingAccountStatuses);

export const tradingAccountSchema = z.object({
    id: z.string().min(1),
    userId: z.string().min(1),
    productId: z.string().min(1),
    phaseIndex: z.number().int(),
    status: tradingAccountStatusSchema,
    startBalance: z.number(),
    equity: z.number(),
    balance: z.number(),
    peakEquity: z.number(),
    dailyStartEquity: z.number(),
    tradingDayKey: z.string(),
    tradingDays: z.array(z.string()),
    dailyPnls: z.array(
        z.object({
            day: z.string().min(1),
            pnl: z.number(),
        }),
    ),
    ruleset: rulesetSchema,
    brokerId: z.string().min(1),
    brokerLogin: z.string(),
    // ponytail: plaintext; encrypt at rest if credentials leave this box
    brokerPassword: z.string(),
});

export const listTradingAccountsQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(10),
    q: z.string().optional(),
    sort: z.enum(["id", "status", "equity", "productId", "userId"]).optional(),
    order: z.enum(["asc", "desc"]).default("asc"),
    status: tradingAccountStatusSchema.optional(),
});

export const tradingAccountOutSchema = tradingAccountSchema.extend({
    kycVerified: z.boolean().optional(),
});

export const tradingAccountListSchema = z.object({
    items: z.array(tradingAccountOutSchema),
    total: z.number().int(),
});

export const ruleBreachSchema = z.object({
    phaseIndex: z.number().int(),
    ruleId: z.string(),
    severity: z.enum(["warn", "flag"]),
    subjectId: z.string(),
    positionId: z.string().nullable(),
    ts: z.string(),
});

export type TradingAccountStatus = z.infer<typeof tradingAccountStatusSchema>;
export type TradingAccount = z.infer<typeof tradingAccountSchema>;
