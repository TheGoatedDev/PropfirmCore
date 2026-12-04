import { jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

// Structural shape of @propfirmcore/access `Permissions`; access owns the
// catalog and depends on this package, so naming its type here would be a cycle.
type StoredPermissions = { readonly [resource: string]: readonly string[] };

export const firmRoles = pgTable("firm_role", {
    name: text("name").primaryKey(),
    permissions: jsonb("permissions").$type<StoredPermissions>().notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
        .defaultNow()
        .$onUpdate(() => new Date())
        .notNull(),
});
