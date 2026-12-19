import { pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "./auth.ts";

/** A User who opted in to refer others (ADR 0032). One row per User. */
export const affiliates = pgTable("affiliates", {
    userId: text("user_id")
        .primaryKey()
        .references(() => user.id),
    code: text("code").notNull().unique(),
    disabledAt: timestamp("disabled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
        .notNull()
        .defaultNow(),
});
