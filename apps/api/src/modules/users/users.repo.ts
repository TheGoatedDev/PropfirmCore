import { type Db, user } from "@propfirmcore/db";
import { and, eq, ne, sql } from "drizzle-orm";

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export async function byId(db: Db | Tx, id: string) {
    const rows = await db.select().from(user).where(eq(user.id, id)).limit(1);
    return rows[0];
}

/**
 * Serialize ban and Role changes, then check an unbanned Admin other than
 * `id` survives. Two Staff banning each other's Admins at once would
 * otherwise both see the other still standing.
 */
export async function anotherAdmin(tx: Tx, id: string): Promise<boolean> {
    const rows = await tx
        .select({ id: user.id })
        .from(user)
        .where(
            and(
                eq(user.role, "admin"),
                eq(user.banned, false),
                ne(user.id, id),
            ),
        )
        .limit(1);
    return rows.length > 0;
}

export async function lockUserAdmin(tx: Tx): Promise<void> {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('user-admin'))`);
}
