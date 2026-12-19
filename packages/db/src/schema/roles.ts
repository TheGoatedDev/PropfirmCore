import { createId } from "@paralleldrive/cuid2";
import { jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

// Looser than `Permissions` (@propfirmcore/contracts/roles): stored Roles may
// name actions a later release removed. Access cleans them on every read.
interface StoredPermissions {
    readonly [resource: string]: readonly string[];
}

export const firmRoles = pgTable("firm_role", {
    // Roles made before CUID2 keep their name as id (migration 0019).
    id: text("id")
        .primaryKey()
        .$defaultFn(() => createId()),
    name: text("name").notNull().unique(),
    permissions: jsonb("permissions").$type<StoredPermissions>().notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
        .defaultNow()
        .$onUpdate(() => new Date())
        .notNull(),
});
