import { createId } from "@paralleldrive/cuid2";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import {
    boolean,
    index,
    integer,
    pgTable,
    text,
    timestamp,
    uniqueIndex,
} from "drizzle-orm/pg-core";

export const user = pgTable(
    "user",
    {
        id: text("id")
            .primaryKey()
            .$defaultFn(() => createId()),
        name: text("name").notNull(),
        email: text("email").notNull().unique(),
        emailVerified: boolean("email_verified").default(false).notNull(),
        image: text("image"),
        createdAt: timestamp("created_at").defaultNow().notNull(),
        updatedAt: timestamp("updated_at")
            .defaultNow()
            .$onUpdate(() => new Date())
            .notNull(),
        role: text("role").default("trader").notNull(),
        kycVerified: boolean("kyc_verified").default(false).notNull(),
        banned: boolean("banned").default(false).notNull(),
        /** The Affiliate whose code this User signed up through (ADR 0032). */
        referredById: text("referred_by_id").references(
            (): AnyPgColumn => user.id
        ),
        // Millisecond precision so a JS Date cursor round-trips exactly.
        referredAt: timestamp("referred_at", {
            withTimezone: true,
            precision: 3,
        }),
    },
    (t) => [index("user_referred_by_idx").on(t.referredById, t.referredAt)]
);

export const session = pgTable(
    "session",
    {
        id: text("id")
            .primaryKey()
            .$defaultFn(() => createId()),
        expiresAt: timestamp("expires_at").notNull(),
        token: text("token").notNull().unique(),
        createdAt: timestamp("created_at").defaultNow().notNull(),
        updatedAt: timestamp("updated_at")
            .defaultNow()
            .$onUpdate(() => new Date())
            .notNull(),
        ipAddress: text("ip_address"),
        userAgent: text("user_agent"),
        userId: text("user_id")
            .notNull()
            .references(() => user.id, { onDelete: "cascade" }),
    },
    (table) => [index("session_userId_idx").on(table.userId)]
);

export const account = pgTable(
    "account",
    {
        id: text("id")
            .primaryKey()
            .$defaultFn(() => createId()),
        accountId: text("account_id").notNull(),
        providerId: text("provider_id").notNull(),
        userId: text("user_id")
            .notNull()
            .references(() => user.id, { onDelete: "cascade" }),
        accessToken: text("access_token"),
        refreshToken: text("refresh_token"),
        idToken: text("id_token"),
        accessTokenExpiresAt: timestamp("access_token_expires_at"),
        refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
        scope: text("scope"),
        password: text("password"),
        createdAt: timestamp("created_at").defaultNow().notNull(),
        updatedAt: timestamp("updated_at")
            .defaultNow()
            .$onUpdate(() => new Date())
            .notNull(),
    },
    (table) => [index("account_userId_idx").on(table.userId)]
);

export const verification = pgTable(
    "verification",
    {
        id: text("id")
            .primaryKey()
            .$defaultFn(() => createId()),
        identifier: text("identifier").notNull(),
        value: text("value").notNull(),
        expiresAt: timestamp("expires_at").notNull(),
        createdAt: timestamp("created_at").defaultNow().notNull(),
        updatedAt: timestamp("updated_at")
            .defaultNow()
            .$onUpdate(() => new Date())
            .notNull(),
    },
    (table) => [index("verification_identifier_idx").on(table.identifier)]
);

/**
 * Better Auth apiKey plugin table. One Ingest key per Broker:
 * `referenceId` is the Broker id. `key` is the SHA-256 (base64url) of the key.
 */
export const apikey = pgTable(
    "apikey",
    {
        id: text("id")
            .primaryKey()
            .$defaultFn(() => createId()),
        configId: text("config_id").default("default").notNull(),
        name: text("name"),
        start: text("start"),
        referenceId: text("reference_id").notNull(),
        prefix: text("prefix"),
        key: text("key").notNull(),
        refillInterval: integer("refill_interval"),
        refillAmount: integer("refill_amount"),
        lastRefillAt: timestamp("last_refill_at"),
        enabled: boolean("enabled").default(true),
        rateLimitEnabled: boolean("rate_limit_enabled").default(false),
        rateLimitTimeWindow: integer("rate_limit_time_window"),
        rateLimitMax: integer("rate_limit_max"),
        requestCount: integer("request_count").default(0),
        remaining: integer("remaining"),
        lastRequest: timestamp("last_request"),
        expiresAt: timestamp("expires_at"),
        createdAt: timestamp("created_at").defaultNow().notNull(),
        updatedAt: timestamp("updated_at")
            .defaultNow()
            .$onUpdate(() => new Date())
            .notNull(),
        permissions: text("permissions"),
        metadata: text("metadata"),
    },
    (t) => [
        index("apikey_config_id_idx").on(t.configId),
        index("apikey_reference_id_idx").on(t.referenceId),
        uniqueIndex("apikey_key_idx").on(t.key),
    ]
);
