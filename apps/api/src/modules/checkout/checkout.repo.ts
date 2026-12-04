import { type Db, payments } from "@propfirmcore/db";
import { and, asc, eq } from "drizzle-orm";
import { afterCursor, type CursorQuery, toPage } from "@/shared/pagination.ts";

export async function getPayment(db: Db, id: string) {
    const rows = await db
        .select()
        .from(payments)
        .where(eq(payments.id, id))
        .limit(1);
    return rows[0];
}

/** Every payment, or only `userId`'s when given. Ordered by id. */
export async function listPayments(
    db: Db,
    userId: string | undefined,
    page: CursorQuery,
) {
    const rows = await db
        .select()
        .from(payments)
        .where(
            and(
                userId ? eq(payments.userId, userId) : undefined,
                afterCursor([payments.id], page.cursor),
            ),
        )
        .orderBy(asc(payments.id))
        .limit(page.limit + 1);
    return toPage(rows, page.limit, (r) => [r.id]);
}
