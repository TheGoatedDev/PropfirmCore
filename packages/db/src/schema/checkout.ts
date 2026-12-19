import { createId } from "@paralleldrive/cuid2";
import {
    doublePrecision,
    index,
    pgEnum,
    pgTable,
    primaryKey,
    text,
    timestamp,
    uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "./auth.ts";
import { tradingAccounts } from "./trading-accounts.ts";

export const paymentStatuses = [
    "pending",
    "paid",
    "failed",
    "canceled",
    "refunded",
    "disputed",
    "charged_back",
] as const;

export const paymentStatusEnum = pgEnum("payment_status", paymentStatuses);

export const payments = pgTable(
    "payments",
    {
        id: text("id")
            .primaryKey()
            .$defaultFn(() => createId()),
        userId: text("user_id")
            .notNull()
            .references(() => user.id),
        productId: text("product_id").notNull(),
        amount: doublePrecision("amount").notNull(),
        currency: text("currency").notNull(),
        provider: text("provider").notNull(),
        providerRef: text("provider_ref"),
        status: paymentStatusEnum("status").notNull(),
        brokerId: text("broker_id").notNull(),
        tradingAccountId: text("trading_account_id").references(
            () => tradingAccounts.id
        ),
        // Millisecond precision so a JS Date cursor round-trips exactly.
        createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
            .notNull()
            .defaultNow(),
    },
    (t) => [
        index("payments_created_at_id_idx").on(t.createdAt, t.id),
        // A provider session belongs to one payment.
        uniqueIndex("payments_provider_ref_idx").on(t.provider, t.providerRef),
    ]
);

/** Provider events already applied: a redelivered event id changes nothing. */
export const paymentEvents = pgTable(
    "payment_events",
    {
        provider: text("provider").notNull(),
        eventId: text("event_id").notNull(),
        type: text("type").notNull(),
        paymentId: text("payment_id")
            .notNull()
            .references(() => payments.id),
        receivedAt: timestamp("received_at", { withTimezone: true })
            .notNull()
            .defaultNow(),
    },
    (t) => [primaryKey({ columns: [t.provider, t.eventId] })]
);

/** A checkout provider's API keys, one row per provider (ADR 0031). Never in Firm config. */
export const checkoutCredentials = pgTable("checkout_credentials", {
    provider: text("provider").primaryKey(),
    secretKey: text("secret_key").notNull(),
    webhookSecret: text("webhook_secret").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
        .notNull()
        .defaultNow(),
});
