import { createId } from "@paralleldrive/cuid2";
import type { BrandInput } from "@propfirmcore/contracts/brand";
import type { FirmPayout, Ruleset } from "@propfirmcore/contracts/firm";
import {
    kycGates,
    onUncoverablePolicies,
    payoutModes,
    phaseKinds,
} from "@propfirmcore/contracts/firm";
import {
    boolean,
    doublePrecision,
    integer,
    jsonb,
    pgEnum,
    pgTable,
    primaryKey,
    text,
} from "drizzle-orm/pg-core";

export const phaseKindEnum = pgEnum("phase_kind", phaseKinds);
export const payoutModeEnum = pgEnum("payout_mode", payoutModes);
export const onUncoverableEnum = pgEnum(
    "on_uncoverable",
    onUncoverablePolicies
);
export const kycGateEnum = pgEnum("kyc_gate", kycGates);

export const firms = pgTable("firm", {
    id: text("id")
        .primaryKey()
        .$defaultFn(() => createId()),
    name: text("name").notNull(),
    dailyCloseTz: text("daily_close_tz").notNull(),
    dailyCloseTime: text("daily_close_time").notNull(),
    modulesAffiliates: boolean("modules_affiliates").notNull(),
    modulesKyc: boolean("modules_kyc").notNull(),
    modulesKycGate: kycGateEnum("modules_kyc_gate").notNull().default("payout"),
    modulesMultiBrand: boolean("modules_multi_brand").notNull(),
    checkoutProvider: text("checkout_provider").notNull(),
    checkoutCurrency: text("checkout_currency").notNull(),
    payoutOnUncoverable: onUncoverableEnum("payout_on_uncoverable").notNull(),
    // The rest of FirmConfig.payout: rails, webhookUrl, chain, hold hours.
    payoutSettings: jsonb("payout_settings")
        .$type<Omit<FirmPayout, "onUncoverable">>()
        .notNull()
        .default({}),
    brand: jsonb("brand").$type<BrandInput>().notNull().default({}),
});

export const products = pgTable("products", {
    id: text("id")
        .primaryKey()
        .$defaultFn(() => createId()),
    name: text("name").notNull(),
    payoutSplit: doublePrecision("payout_split"),
    payoutMode: payoutModeEnum("payout_mode"),
    payoutOnUncoverable: onUncoverableEnum("payout_on_uncoverable"),
});

export const productBrokers = pgTable(
    "product_brokers",
    {
        productId: text("product_id").notNull(),
        brokerId: text("broker_id").notNull(),
    },
    (t) => [primaryKey({ columns: [t.productId, t.brokerId] })]
);

export const phases = pgTable(
    "phases",
    {
        productId: text("product_id").notNull(),
        idx: integer("idx").notNull(),
        name: text("name").notNull(),
        kind: phaseKindEnum("kind").notNull(),
        balance: doublePrecision("balance").notNull(),
        fee: doublePrecision("fee"),
        profitTarget: doublePrecision("profit_target").notNull(),
        maxDrawdown: doublePrecision("max_drawdown").notNull(),
        dailyDrawdown: doublePrecision("daily_drawdown").notNull(),
        minTradingDays: integer("min_trading_days").notNull(),
        maxWarnings: integer("max_warnings"),
        consistency: jsonb("consistency").$type<Ruleset["consistency"]>(),
        weekend: jsonb("weekend").$type<Ruleset["weekend"]>(),
        maxLot: jsonb("max_lot").$type<Ruleset["maxLot"]>(),
    },
    (t) => [primaryKey({ columns: [t.productId, t.idx] })]
);
