import { sql } from "drizzle-orm";
import { pgTable, text } from "drizzle-orm/pg-core";

export const brokers = pgTable("brokers", {
    id: text("id").primaryKey().default(sql`gen_random_uuid()::text`),
    name: text("name").notNull(),
    bridgeProvider: text("bridge_provider").notNull(),
    bridgeUrl: text("bridge_url"),
    ingestKeyHash: text("ingest_key_hash").unique(),
    bridgeKey: text("bridge_key"),
});
