import type { Db } from "@propfirmcore/db";
import { payments } from "@propfirmcore/db";
import { and, eq } from "drizzle-orm";
import type { CreatedAtQuery } from "@/shared/pagination.ts";
import { byCreatedAt, toPage } from "@/shared/pagination.ts";

export async function getPayment(db: Db, id: string) {
    const rows = await db
        .select()
        .from(payments)
        .where(eq(payments.id, id))
        .limit(1);
    return rows[0];
}

/** Every payment, or only `userId`'s when given. Ordered by createdAt. */
export async function listPayments(
    db: Db,
    userId: string | undefined,
    page: CreatedAtQuery
) {
    const order = byCreatedAt(payments, page);
    const rows = await db
        .select()
        .from(payments)
        .where(
            and(userId ? eq(payments.userId, userId) : undefined, order.where)
        )
        .orderBy(...order.orderBy)
        .limit(page.limit + 1);
    return toPage(rows, page.limit, order.keyOf);
}
