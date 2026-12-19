import type { AffiliateMe } from "@propfirmcore/contracts/affiliates";
import type { Db } from "@propfirmcore/db";
import { affiliates } from "@propfirmcore/db";
import { eq } from "drizzle-orm";

type Row = typeof affiliates.$inferSelect;

export function affiliateOut(row: Row): AffiliateMe {
    return {
        code: row.code,
        disabled: row.disabledAt !== null,
        createdAt: row.createdAt.toISOString(),
    };
}

export async function findAffiliate(
    db: Db,
    userId: string
): Promise<Row | undefined> {
    const [row] = await db
        .select()
        .from(affiliates)
        .where(eq(affiliates.userId, userId))
        .limit(1);
    return row;
}

/** Inserts unless the User or the code exists; true when it inserted. */
export async function insertAffiliate(
    db: Db,
    userId: string,
    code: string
): Promise<boolean> {
    const rows = await db
        .insert(affiliates)
        .values({ userId, code })
        .onConflictDoNothing()
        .returning({ userId: affiliates.userId });
    return rows.length > 0;
}
