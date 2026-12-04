import { createId } from "@paralleldrive/cuid2";
import {
    type Payout,
    payoutReasons,
    payoutStatuses,
} from "@propfirmcore/contracts/payouts";
import { doublePrecision, pgEnum, pgTable, text } from "drizzle-orm/pg-core";
import { user } from "./auth.ts";
import { tradingAccounts } from "./trading-accounts.ts";

type Same<A, B> = [A, B] extends [B, A] ? true : { expected: A; got: B };

export const payoutStatusEnum = pgEnum("payout_status", payoutStatuses);
export const payoutReasonEnum = pgEnum("payout_reason", payoutReasons);

export const payouts = pgTable("payouts", {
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
});

true satisfies Same<typeof payouts.$inferSelect, Payout>;
