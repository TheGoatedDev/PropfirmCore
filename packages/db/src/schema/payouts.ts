import { createId } from "@paralleldrive/cuid2";
import type { Payout } from "@propfirmcore/contracts/payouts";
import {
    destinationKinds,
    payoutRails,
    payoutReasons,
    payoutStatuses,
} from "@propfirmcore/contracts/payouts";
import {
    boolean,
    doublePrecision,
    index,
    integer,
    pgEnum,
    pgTable,
    text,
    timestamp,
} from "drizzle-orm/pg-core";
import { user } from "./auth.ts";
import { tradingAccounts } from "./trading-accounts.ts";

type Same<A, B> = [A, B] extends [B, A] ? true : { expected: A; got: B };

export const destinationKindEnum = pgEnum(
    "payout_destination_kind",
    destinationKinds
);

/**
 * Where a trader wants payouts sent. `details` is AES-256-GCM ciphertext of
 * the full account or address; only `label` (masked) is ever shown.
 */
export const payoutDestinations = pgTable(
    "payout_destinations",
    {
        id: text("id")
            .primaryKey()
            .$defaultFn(() => createId()),
        userId: text("user_id")
            .notNull()
            .references(() => user.id),
        kind: destinationKindEnum("kind").notNull(),
        format: text("format").notNull(),
        holderName: text("holder_name").notNull(),
        label: text("label").notNull(),
        details: text("details").notNull(),
        /** The rail's own id for it, such as a Wise recipient id. */
        providerRef: text("provider_ref"),
        /** sha256 of the emailed token; cleared once confirmed. */
        confirmTokenHash: text("confirm_token_hash"),
        confirmExpiresAt: timestamp("confirm_expires_at", {
            withTimezone: true,
        }),
        confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
        usableAt: timestamp("usable_at", { withTimezone: true }),
        removedAt: timestamp("removed_at", { withTimezone: true }),
        createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
            .notNull()
            .defaultNow(),
    },
    (t) => [
        index("payout_destinations_user_idx").on(t.userId),
        index("payout_destinations_token_idx").on(t.confirmTokenHash),
    ]
);

export const payoutRailEnum = pgEnum("payout_rail", payoutRails);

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
        rail: payoutRailEnum("rail"),
        providerRef: text("provider_ref"),
        attempt: integer("attempt").notNull().default(0),
        sendingSince: timestamp("sending_since", {
            withTimezone: true,
            precision: 3,
        }),
        needsAttention: boolean("needs_attention").notNull().default(false),
    },
    (t) => [
        index("payouts_created_at_id_idx").on(t.createdAt, t.id),
        index("payouts_sending_idx").on(t.status, t.sendingSince),
    ]
);

// biome-ignore lint/suspicious/noUnusedExpressions: compile-time check that the row type matches the contract
true satisfies Same<typeof payouts.$inferSelect, Payout>;

/**
 * The destination as it was when the payout was requested. Approve and pay
 * use this copy, so a later change to the trader's destinations cannot
 * redirect the payout. `details` is AES-256-GCM ciphertext.
 */
export const payoutDestinationCopies = pgTable("payout_destination_copies", {
    payoutId: text("payout_id")
        .primaryKey()
        .references(() => payouts.id),
    destinationId: text("destination_id")
        .notNull()
        .references(() => payoutDestinations.id),
    kind: destinationKindEnum("kind").notNull(),
    format: text("format").notNull(),
    holderName: text("holder_name").notNull(),
    label: text("label").notNull(),
    details: text("details").notNull(),
    providerRef: text("provider_ref"),
});

/** Rail secrets (API keys, signing secrets), AES-256-GCM sealed JSON. */
export const payoutRailCredentials = pgTable("payout_rail_credentials", {
    rail: payoutRailEnum("rail").primaryKey(),
    secret: text("secret").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
        .notNull()
        .defaultNow(),
});

/** Rail events seen, so a retried callback or a reconcile poll applies once. */
export const payoutRailEvents = pgTable("payout_rail_events", {
    eventId: text("event_id").primaryKey(),
    payoutId: text("payout_id")
        .notNull()
        .references(() => payouts.id),
    attempt: integer("attempt").notNull(),
    outcome: text("outcome").notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true })
        .notNull()
        .defaultNow(),
});
