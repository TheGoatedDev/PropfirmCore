import { createId } from "@paralleldrive/cuid2";
import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const brokers = pgTable("brokers", {
    id: text("id")
        .primaryKey()
        .$defaultFn(() => createId()),
    name: text("name").notNull(),
    /** Index in the Firm config; rows are read back in this order. */
    position: integer("position").notNull().default(0),
    bridgeProvider: text("bridge_provider").notNull(),
    bridgeUrl: text("bridge_url"),
    bridgeKey: text("bridge_key"),
    /** The key a rotation replaced; deliveries sign with both until it expires. */
    bridgeKeyPrevious: text("bridge_key_previous"),
    bridgeKeyPreviousUntil: timestamp("bridge_key_previous_until", {
        withTimezone: true,
    }),
    /** Failed deliveries in a row; any success resets it. */
    bridgeFailureCount: integer("bridge_failure_count").notNull().default(0),
    /** Set when the failure count hits the limit; an Admin re-enables. */
    bridgeDisabledAt: timestamp("bridge_disabled_at", { withTimezone: true }),
});
