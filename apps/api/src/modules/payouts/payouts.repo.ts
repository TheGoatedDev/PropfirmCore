import {
    type Db,
    payouts,
    tradingAccountFromRow,
    tradingAccounts,
} from "@propfirmcore/db";
import { eq } from "drizzle-orm";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type Exec = Db | Tx;

export async function loadAccount(db: Exec, id: string, lock = false) {
    const rows = lock
        ? await db
              .select()
              .from(tradingAccounts)
              .where(eq(tradingAccounts.id, id))
              .for("update")
              .limit(1)
        : await db
              .select()
              .from(tradingAccounts)
              .where(eq(tradingAccounts.id, id))
              .limit(1);
    return rows[0] ? tradingAccountFromRow(rows[0]) : null;
}

export async function lockPayout(db: Exec, id: string) {
    const rows = await db
        .select()
        .from(payouts)
        .where(eq(payouts.id, id))
        .for("update")
        .limit(1);
    return rows[0];
}

export async function loadOpen(db: Exec, tradingAccountId: string) {
    return db
        .select()
        .from(payouts)
        .where(eq(payouts.tradingAccountId, tradingAccountId));
}

export async function getPayout(db: Db, id: string) {
    const rows = await db
        .select()
        .from(payouts)
        .where(eq(payouts.id, id))
        .limit(1);
    return rows[0];
}

/** Every payout, or only `userId`'s when given. */
export function listPayouts(db: Db, userId?: string) {
    return userId
        ? db.select().from(payouts).where(eq(payouts.userId, userId))
        : db.select().from(payouts);
}

export async function accountOwner(
    db: Db,
    tradingAccountId: string,
): Promise<string | undefined> {
    const rows = await db
        .select({ userId: tradingAccounts.userId })
        .from(tradingAccounts)
        .where(eq(tradingAccounts.id, tradingAccountId))
        .limit(1);
    return rows[0]?.userId;
}
