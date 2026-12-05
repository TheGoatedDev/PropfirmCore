import { createId } from "@paralleldrive/cuid2";
import { pgTable, text } from "drizzle-orm/pg-core";

export const brokers = pgTable("brokers", {
    id: text("id")
        .primaryKey()
        .$defaultFn(() => createId()),
    name: text("name").notNull(),
    bridgeProvider: text("bridge_provider").notNull(),
    bridgeUrl: text("bridge_url"),
    bridgeKey: text("bridge_key"),
});
