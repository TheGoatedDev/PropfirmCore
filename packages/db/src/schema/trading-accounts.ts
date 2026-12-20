import { createId } from "@paralleldrive/cuid2";
import type { Ruleset } from "@propfirmcore/contracts/firm";
import type { Fill, Position, Snapshot } from "@propfirmcore/contracts/ingest";
import {
    assetClasses,
    fillSchema,
    fillSides,
} from "@propfirmcore/contracts/ingest";
import type { TradingAccount } from "@propfirmcore/contracts/trading-accounts";
import {
    tradingAccountSchema,
    tradingAccountStatuses,
} from "@propfirmcore/contracts/trading-accounts";
import {
    doublePrecision,
    integer,
    jsonb,
    pgEnum,
    pgTable,
    primaryKey,
    text,
    timestamp,
} from "drizzle-orm/pg-core";
import { user } from "./auth.ts";

type Same<A, B> = [A, B] extends [B, A] ? true : { expected: A; got: B };

export const tradingAccountStatusEnum = pgEnum(
    "trading_account_status",
    tradingAccountStatuses
);
export const assetClassEnum = pgEnum("asset_class", assetClasses);
export const fillSideEnum = pgEnum("fill_side", fillSides);

export const tradingAccounts = pgTable("trading_accounts", {
    id: text("id")
        .primaryKey()
        .$defaultFn(() => createId()),
    userId: text("user_id")
        .notNull()
        .references(() => user.id),
    productId: text("product_id").notNull(),
    phaseIndex: integer("phase_index").notNull(),
    status: tradingAccountStatusEnum("status").notNull(),
    startBalance: doublePrecision("start_balance").notNull(),
    equity: doublePrecision("equity").notNull(),
    balance: doublePrecision("balance").notNull(),
    peakEquity: doublePrecision("peak_equity").notNull(),
    dailyStartEquity: doublePrecision("daily_start_equity").notNull(),
    tradingDayKey: text("trading_day_key").notNull(),
    tradingDays: jsonb("trading_days").$type<string[]>().notNull(),
    dailyPnls: jsonb("daily_pnls")
        .$type<TradingAccount["dailyPnls"]>()
        .notNull(),
    ruleset: jsonb("ruleset").$type<Ruleset>().notNull(),
    brokerId: text("broker_id").notNull(),
    brokerLogin: text("broker_login").notNull(),
    brokerPassword: text("broker_password").notNull(),
    // Newest settled snapshot; an older redelivery is dropped. Not on the wire.
    lastSnapshotAt: timestamp("last_snapshot_at", { withTimezone: true }),
});

export const snapshots = pgTable("snapshots", {
    externalId: text("external_id").primaryKey(),
    tradingAccountId: text("trading_account_id")
        .notNull()
        .references(() => tradingAccounts.id),
    equity: doublePrecision("equity").notNull(),
    balance: doublePrecision("balance").notNull(),
    ts: text("ts").notNull(),
    positions: jsonb("positions").$type<Position[]>().notNull(),
});

export const fills = pgTable("fills", {
    externalId: text("external_id").primaryKey(),
    tradingAccountId: text("trading_account_id")
        .notNull()
        .references(() => tradingAccounts.id),
    positionId: text("position_id").notNull(),
    symbol: text("symbol").notNull(),
    class: assetClassEnum("class").notNull(),
    qty: doublePrecision("qty").notNull(),
    price: doublePrecision("price").notNull(),
    side: fillSideEnum("side").notNull(),
    ts: text("ts").notNull(),
    multiplier: doublePrecision("multiplier").notNull(),
    tickSize: doublePrecision("tick_size").notNull(),
    currency: text("currency").notNull(),
});

export const breachSeverities = ["warn", "flag"] as const;
export const breachSeverityEnum = pgEnum("breach_severity", breachSeverities);

export const ruleBreaches = pgTable(
    "rule_breaches",
    {
        tradingAccountId: text("trading_account_id")
            .notNull()
            .references(() => tradingAccounts.id),
        phaseIndex: integer("phase_index").notNull(),
        ruleId: text("rule_id").notNull(),
        severity: breachSeverityEnum("severity").notNull(),
        subjectId: text("subject_id").notNull(),
        positionId: text("position_id"),
        ts: text("ts").notNull(),
    },
    (t) => [
        primaryKey({
            columns: [t.tradingAccountId, t.phaseIndex, t.ruleId, t.subjectId],
        }),
    ]
);

/**
 * Breach closes waiting for the Broker to confirm. Written in the settle
 * transaction; a row goes only when the bridge answers 2xx.
 */
export const pendingCloses = pgTable(
    "pending_closes",
    {
        tradingAccountId: text("trading_account_id")
            .notNull()
            .references(() => tradingAccounts.id),
        positionId: text("position_id").notNull(),
        attempts: integer("attempts").notNull().default(0),
        nextAttemptAt: timestamp("next_attempt_at", {
            withTimezone: true,
            precision: 3,
        })
            .notNull()
            .defaultNow(),
        createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
            .notNull()
            .defaultNow(),
    },
    (t) => [primaryKey({ columns: [t.tradingAccountId, t.positionId] })]
);

// biome-ignore lint/suspicious/noUnusedExpressions: compile-time check that the row type matches the contract
true satisfies Same<
    typeof tradingAccounts.$inferSelect,
    TradingAccount & { lastSnapshotAt: Date | null }
>;
// biome-ignore lint/suspicious/noUnusedExpressions: compile-time check that the row type matches the contract
true satisfies Same<
    typeof fills.$inferSelect,
    Fill & { tradingAccountId: string }
>;
// biome-ignore lint/suspicious/noUnusedExpressions: compile-time check that the row type matches the contract
true satisfies Same<
    typeof snapshots.$inferSelect,
    Snapshot & { tradingAccountId: string }
>;

export function tradingAccountFromRow(
    row: typeof tradingAccounts.$inferSelect
): TradingAccount {
    return tradingAccountSchema.parse(row);
}

export function tradingAccountToRow(
    account: TradingAccount
): typeof tradingAccounts.$inferInsert {
    return tradingAccountSchema.parse(account);
}

export function fillToRow(
    tradingAccountId: string,
    fill: Fill
): typeof fills.$inferInsert {
    return { tradingAccountId, ...fillSchema.parse(fill) };
}
