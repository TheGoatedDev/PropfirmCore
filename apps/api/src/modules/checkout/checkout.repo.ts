import { type Db, payments } from "@propfirmcore/db";
import { eq } from "drizzle-orm";

export async function getPayment(db: Db, id: string) {
    const rows = await db
        .select()
        .from(payments)
        .where(eq(payments.id, id))
        .limit(1);
    return rows[0];
}

/** Every payment, or only `userId`'s when given. */
export function listPayments(db: Db, userId?: string) {
    return userId
        ? db.select().from(payments).where(eq(payments.userId, userId))
        : db.select().from(payments);
}
