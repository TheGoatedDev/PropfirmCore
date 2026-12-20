import type { Exec } from "@propfirmcore/db";
import { payoutDestinations } from "@propfirmcore/db";
import { and, asc, eq, isNull } from "drizzle-orm";

export type DestinationRow = typeof payoutDestinations.$inferSelect;
export type NewDestination = typeof payoutDestinations.$inferInsert;

export async function insertDestination(db: Exec, row: NewDestination) {
    const [out] = await db.insert(payoutDestinations).values(row).returning();
    return out as DestinationRow;
}

export async function deleteDestination(db: Exec, id: string) {
    await db.delete(payoutDestinations).where(eq(payoutDestinations.id, id));
}

/** A trader's destinations that are not removed, oldest first. */
export async function listDestinations(db: Exec, userId: string) {
    return await db
        .select()
        .from(payoutDestinations)
        .where(
            and(
                eq(payoutDestinations.userId, userId),
                isNull(payoutDestinations.removedAt)
            )
        )
        .orderBy(asc(payoutDestinations.createdAt), asc(payoutDestinations.id));
}

export async function getOwnDestination(db: Exec, userId: string, id: string) {
    const rows = await db
        .select()
        .from(payoutDestinations)
        .where(
            and(
                eq(payoutDestinations.id, id),
                eq(payoutDestinations.userId, userId),
                isNull(payoutDestinations.removedAt)
            )
        )
        .limit(1);
    return rows[0];
}

export async function byTokenHash(db: Exec, hash: string) {
    const rows = await db
        .select()
        .from(payoutDestinations)
        .where(
            and(
                eq(payoutDestinations.confirmTokenHash, hash),
                isNull(payoutDestinations.removedAt)
            )
        )
        .limit(1);
    return rows[0];
}

export async function updateDestination(
    db: Exec,
    id: string,
    set: Partial<NewDestination>
) {
    const [out] = await db
        .update(payoutDestinations)
        .set(set)
        .where(eq(payoutDestinations.id, id))
        .returning();
    return out as DestinationRow;
}
