import { createId } from "@paralleldrive/cuid2";
import {
    doublePrecision,
    index,
    pgEnum,
    pgTable,
    text,
    timestamp,
} from "drizzle-orm/pg-core";
import { user } from "./auth.ts";
import { tradingAccounts } from "./trading-accounts.ts";

export const paymentStatuses = [
    "pending",
    "paid",
    "failed",
    "canceled",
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
            () => tradingAccounts.id,
        ),
        // Millisecond precision so a JS Date cursor round-trips exactly.
        createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
            .notNull()
            .defaultNow(),
    },
    (t) => [index("payments_created_at_id_idx").on(t.createdAt, t.id)],
);
