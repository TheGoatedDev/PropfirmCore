import {
    type Db,
    payouts,
    tradingAccountFromRow,
    tradingAccounts,
} from "@propfirmcore/db";
import { and, asc, eq } from "drizzle-orm";
import { afterCursor, type CursorQuery, toPage } from "@/shared/pagination.ts";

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

/** Payouts by id: `userId`'s only, or one trading account's, when given. */
export async function listPayouts(
    db: Db,
    filter: { userId?: string; tradingAccountId?: string },
    page: CursorQuery,
) {
    const rows = await db
        .select()
        .from(payouts)
        .where(
            and(
                filter.userId ? eq(payouts.userId, filter.userId) : undefined,
                filter.tradingAccountId
                    ? eq(payouts.tradingAccountId, filter.tradingAccountId)
                    : undefined,
                afterCursor([payouts.id], page.cursor),
            ),
        )
        .orderBy(asc(payouts.id))
        .limit(page.limit + 1);
    return toPage(rows, page.limit, (r) => [r.id]);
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
