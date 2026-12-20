import { createId } from "@paralleldrive/cuid2";
import {
    commissionEntryKinds,
    commissionStatuses,
} from "@propfirmcore/contracts/affiliates";
import {
    doublePrecision,
    index,
    pgEnum,
    pgTable,
    text,
    timestamp,
    uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "./auth.ts";
import { payments } from "./checkout.ts";

/** A User who opted in to refer others (ADR 0034). One row per User. */
export const affiliates = pgTable("affiliates", {
    userId: text("user_id")
        .primaryKey()
        .references(() => user.id),
    code: text("code").notNull().unique(),
    disabledAt: timestamp("disabled_at", { withTimezone: true }),
    // Millisecond precision so a JS Date cursor round-trips exactly.
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
        .notNull()
        .defaultNow(),
});

export const commissionEntryKindEnum = pgEnum(
    "commission_entry_kind",
    commissionEntryKinds
);
export const commissionStatusEnum = pgEnum(
    "commission_status",
    commissionStatuses
);

/** Staff marking an Affiliate's whole Payable paid; cash moved by hand. */
export const commissionPayouts = pgTable(
    "commission_payouts",
    {
        id: text("id")
            .primaryKey()
            .$defaultFn(() => createId()),
        affiliateId: text("affiliate_id")
            .notNull()
            .references(() => affiliates.userId),
        amount: doublePrecision("amount").notNull(),
        currency: text("currency").notNull(),
        staffId: text("staff_id")
            .notNull()
            .references(() => user.id),
        createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
            .notNull()
            .defaultNow(),
    },
    (t) => [index("commission_payouts_affiliate_idx").on(t.affiliateId)]
);

/**
 * The Commission ledger: signed amounts in major units of the firm currency.
 * `status` is set on `commission` rows only; `payoutId` once paid.
 */
export const commissionEntries = pgTable(
    "commission_entries",
    {
        id: text("id")
            .primaryKey()
            .$defaultFn(() => createId()),
        affiliateId: text("affiliate_id")
            .notNull()
            .references(() => affiliates.userId),
        kind: commissionEntryKindEnum("kind").notNull(),
        status: commissionStatusEnum("status"),
        amount: doublePrecision("amount").notNull(),
        currency: text("currency").notNull(),
        rate: doublePrecision("rate"),
        paymentId: text("payment_id").references(() => payments.id),
        note: text("note"),
        staffId: text("staff_id").references(() => user.id),
        payoutId: text("payout_id").references(() => commissionPayouts.id),
        // Millisecond precision so a JS Date cursor round-trips exactly.
        createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
            .notNull()
            .defaultNow(),
    },
    (t) => [
        // One Commission and at most one Clawback per Payment.
        uniqueIndex("commission_entries_payment_kind_idx").on(
            t.paymentId,
            t.kind
        ),
        index("commission_entries_affiliate_idx").on(
            t.affiliateId,
            t.createdAt,
            t.id
        ),
    ]
);
