import { createId } from "@paralleldrive/cuid2";
import type { Payout } from "@propfirmcore/contracts/payouts";
import { payoutReasons, payoutStatuses } from "@propfirmcore/contracts/payouts";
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

type Same<A, B> = [A, B] extends [B, A] ? true : { expected: A; got: B };

export const payoutStatusEnum = pgEnum("payout_status", payoutStatuses);
export const payoutReasonEnum = pgEnum("payout_reason", payoutReasons);

export const payouts = pgTable(
    "payouts",
    {
        id: text("id")
            .primaryKey()
            .$defaultFn(() => createId()),
        userId: text("user_id")
            .notNull()
            .references(() => user.id),
        tradingAccountId: text("trading_account_id")
            .notNull()
            .references(() => tradingAccounts.id),
        amount: doublePrecision("amount").notNull(),
        currency: text("currency").notNull(),
        status: payoutStatusEnum("status").notNull(),
        reason: payoutReasonEnum("reason"),
        // Millisecond precision so a JS Date cursor round-trips exactly.
        createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
            .notNull()
            .defaultNow(),
    },
    (t) => [index("payouts_created_at_id_idx").on(t.createdAt, t.id)]
);

// biome-ignore lint/suspicious/noUnusedExpressions: compile-time check that the row type matches the contract
true satisfies Same<typeof payouts.$inferSelect, Payout>;
