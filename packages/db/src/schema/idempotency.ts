import {
    index,
    integer,
    jsonb,
    pgTable,
    primaryKey,
    text,
    timestamp,
} from "drizzle-orm/pg-core";

/**
 * Idempotency-Key replay store. A row with a null status is in flight.
 * Rows expire after 24h; the API sweeps them on each keyed write.
 */
export const idempotencyKeys = pgTable(
    "idempotency_keys",
    {
        /** Who sent it: a user id, a hashed bearer key, or "anonymous". */
        scope: text("scope").notNull(),
        key: text("key").notNull(),
        method: text("method").notNull(),
        path: text("path").notNull(),
        requestHash: text("request_hash").notNull(),
        status: integer("status"),
        body: text("body"),
        headers: jsonb("headers").$type<Record<string, string>>(),
        createdAt: timestamp("created_at", { withTimezone: true })
            .notNull()
            .defaultNow(),
    },
    (t) => [
        primaryKey({ columns: [t.scope, t.key] }),
        index("idempotency_keys_created_at_idx").on(t.createdAt),
    ],
);
