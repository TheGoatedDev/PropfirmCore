import { z } from "zod";
import { rulesetSchema } from "#/firm/index.ts";
import { fillWireSchema, snapshotWireSchema } from "#/ingest/index.ts";
import {
    currencyCodeSchema,
    cursorPageSchema,
    cursorQuerySchema,
    fromMinor,
    minorUnitsSchema,
    offsetPageSchema,
    sortSchema,
    toMinor,
} from "#/shared/index.ts";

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

/**
 * A trading account on the wire: money in integer minor units of
 * `currency`. Storage and the domain keep major units.
 */
export const tradingAccountWireSchema = tradingAccountSchema.extend({
    startBalance: minorUnitsSchema,
    equity: minorUnitsSchema,
    balance: minorUnitsSchema,
    peakEquity: minorUnitsSchema,
    dailyStartEquity: minorUnitsSchema,
    /** The current trading day; null before the first snapshot. */
    tradingDayKey: z.iso.date().nullable(),
    tradingDays: z.array(z.iso.date()),
    dailyPnls: z.array(
        z.object({
            day: z.iso.date(),
            pnl: minorUnitsSchema,
        }),
    ),
    currency: currencyCodeSchema,
});

export const listTradingAccountsQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(10),
    q: z.string().optional(),
    sort: sortSchema(["id", "status", "equity", "productId", "userId"]).default(
        "id",
    ),
    status: tradingAccountStatusSchema.optional(),
});

/** GET /users/{id}/trading-accounts: a cursor list, for the trader's own table. */
export const listUserTradingAccountsQuerySchema = cursorQuerySchema.extend({
    status: tradingAccountStatusSchema.optional(),
});
export const userTradingAccountListSchema = cursorPageSchema(
    tradingAccountWireSchema,
);

export const tradingAccountOutSchema = tradingAccountWireSchema.extend({
    kycVerified: z.boolean().optional(),
});

export const tradingAccountListSchema = offsetPageSchema(
    tradingAccountOutSchema,
);

export const ruleBreachSchema = z.object({
    phaseIndex: z.number().int(),
    ruleId: z.string(),
    severity: z.enum(["warn", "flag"]),
    subjectId: z.string(),
    positionId: z.string().nullable(),
    ts: z.iso.datetime(),
});

export const ruleBreachListSchema = cursorPageSchema(ruleBreachSchema);

/** A settled fill as stored on a trading account. */
export const fillRowSchema = fillWireSchema.extend({
    tradingAccountId: z.string(),
});
export const fillListSchema = cursorPageSchema(fillRowSchema);

/** A settled equity snapshot as stored on a trading account. */
export const snapshotRowSchema = snapshotWireSchema.extend({
    tradingAccountId: z.string(),
});
export const snapshotListSchema = cursorPageSchema(snapshotRowSchema);

export type TradingAccountStatus = z.infer<typeof tradingAccountStatusSchema>;
export type TradingAccount = z.infer<typeof tradingAccountSchema>;
export type TradingAccountWire = z.infer<typeof tradingAccountWireSchema>;

/** Domain account (major units) to the wire, in the firm currency. */
export function tradingAccountToWire<T extends TradingAccount>(
    account: T,
    currency: string,
): Omit<T, "tradingDayKey"> & {
    tradingDayKey: string | null;
    currency: string;
} {
    const cur = currency.toUpperCase();
    const minor = (n: number) => toMinor(n, cur);
    return {
        ...account,
        startBalance: minor(account.startBalance),
        equity: minor(account.equity),
        balance: minor(account.balance),
        peakEquity: minor(account.peakEquity),
        dailyStartEquity: minor(account.dailyStartEquity),
        tradingDayKey: account.tradingDayKey || null,
        dailyPnls: account.dailyPnls.map((d) => ({
            day: d.day,
            pnl: minor(d.pnl),
        })),
        currency: cur,
    };
}

/** Wire account (minor units) back to major units for display or a book. */
export function tradingAccountFromWire<T extends TradingAccountWire>(
    wire: T,
): Omit<T, "tradingDayKey"> & { tradingDayKey: string } {
    const major = (n: number) => fromMinor(n, wire.currency);
    return {
        ...wire,
        startBalance: major(wire.startBalance),
        equity: major(wire.equity),
        balance: major(wire.balance),
        peakEquity: major(wire.peakEquity),
        dailyStartEquity: major(wire.dailyStartEquity),
        tradingDayKey: wire.tradingDayKey ?? "",
        dailyPnls: wire.dailyPnls.map((d) => ({
            day: d.day,
            pnl: major(d.pnl),
        })),
    };
}
