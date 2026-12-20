import type { TradingAccount } from "@propfirmcore/contracts/trading-accounts";
import type { Db, Tx } from "@propfirmcore/db";
import {
    pendingCloses,
    tradingAccountFromRow,
    tradingAccounts,
} from "@propfirmcore/db";
import type { SettleClose } from "@propfirmcore/domain";
import { event } from "@propfirmcore/telemetry";
import { and, asc, eq, lte, sql } from "drizzle-orm";
import type { BridgeOf } from "@/modules/brokers/index.ts";

const BASE_DELAY_MS = 5000;
const MAX_DELAY_MS = 10 * 60 * 1000;
const BATCH = 50;

/** Delay before the next attempt after `attempts` failures. */
export function closeBackoffMs(attempts: number): number {
    return Math.min(
        BASE_DELAY_MS * 2 ** Math.max(attempts - 1, 0),
        MAX_DELAY_MS
    );
}

/** In the settle transaction: hold each close until the Broker confirms it. */
export async function enqueueCloses(
    tx: Tx,
    bridgeOf: BridgeOf,
    account: TradingAccount,
    closes: SettleClose[]
): Promise<void> {
    if (closes.length === 0 || !bridgeOf(account.brokerId)) {
        return;
    }
    const ids = [...new Set(closes.map((c) => c.positionId))];
    await tx
        .insert(pendingCloses)
        .values(
            ids.map((positionId) => ({
                tradingAccountId: account.id,
                positionId,
            }))
        )
        .onConflictDoNothing();
}

interface Outcome {
    failed: number;
    sent: number;
}

/** Send the given rows, one at a time. A row goes on 2xx; a failure backs it off. */
async function send(
    db: Db,
    bridgeOf: BridgeOf,
    account: TradingAccount,
    rows: { positionId: string; attempts: number }[]
): Promise<Outcome> {
    const bridge = bridgeOf(account.brokerId);
    const out = { sent: 0, failed: 0 };
    if (!bridge) {
        return out;
    }
    for (const row of rows) {
        const key = and(
            eq(pendingCloses.tradingAccountId, account.id),
            eq(pendingCloses.positionId, row.positionId)
        );
        try {
            // biome-ignore lint/performance/noAwaitInLoops: one bridge call at a time per account
            await bridge.closePosition(account, row.positionId);
            await db.delete(pendingCloses).where(key);
            out.sent += 1;
        } catch {
            const attempts = row.attempts + 1;
            await db
                .update(pendingCloses)
                .set({
                    attempts,
                    nextAttemptAt: new Date(
                        Date.now() + closeBackoffMs(attempts)
                    ),
                })
                .where(key);
            out.failed += 1;
        }
    }
    return out;
}

/** After a settle (or a duplicate of one): send this account's pending closes now. */
export async function sendPendingCloses(
    db: Db,
    bridgeOf: BridgeOf,
    account: TradingAccount
): Promise<void> {
    const rows = await db
        .select()
        .from(pendingCloses)
        .where(eq(pendingCloses.tradingAccountId, account.id))
        .orderBy(asc(pendingCloses.createdAt));
    if (rows.length === 0) {
        return;
    }
    const out = await send(db, bridgeOf, account, rows);
    event.set({
        "app.close.sent": out.sent,
        "app.close.failed": out.failed,
    });
}

/** Worker loop body: retry every close whose backoff has passed. */
export async function retryDueCloses(
    db: Db,
    bridgeOf: BridgeOf,
    now = new Date()
): Promise<Outcome> {
    const rows = await db
        .select({
            positionId: pendingCloses.positionId,
            attempts: pendingCloses.attempts,
            account: tradingAccounts,
        })
        .from(pendingCloses)
        .innerJoin(
            tradingAccounts,
            eq(tradingAccounts.id, pendingCloses.tradingAccountId)
        )
        .where(lte(pendingCloses.nextAttemptAt, now))
        .orderBy(asc(pendingCloses.nextAttemptAt))
        .limit(BATCH);
    const byAccount = new Map<string, typeof rows>();
    for (const r of rows) {
        byAccount.set(r.account.id, [
            ...(byAccount.get(r.account.id) ?? []),
            r,
        ]);
    }
    const total = { sent: 0, failed: 0 };
    for (const group of byAccount.values()) {
        const [first] = group;
        if (!first) {
            continue;
        }
        // biome-ignore lint/performance/noAwaitInLoops: accounts one after another keeps bridge load flat
        const out = await send(
            db,
            bridgeOf,
            tradingAccountFromRow(first.account),
            group
        );
        total.sent += out.sent;
        total.failed += out.failed;
    }
    const [left] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(pendingCloses);
    event.set({
        "app.close.sent": total.sent,
        "app.close.failed": total.failed,
        "app.close.pending": left?.n ?? 0,
    });
    return total;
}
