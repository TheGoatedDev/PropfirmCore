import { jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/** One row per KYC provider. `keys` is checked by its zod schema on write and load. */
export const kycCredentials = pgTable("kyc_credentials", {
    provider: text("provider").primaryKey(),
    keys: jsonb("keys").$type<Record<string, string>>().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
        .notNull()
        .defaultNow(),
});
