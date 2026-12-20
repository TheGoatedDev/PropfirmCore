import type { Payout, PayoutRail } from "@propfirmcore/contracts/payouts";
import type { Db, Exec } from "@propfirmcore/db";
import {
    payments,
    payoutDestinationCopies,
    payouts,
    tradingAccountFromRow,
    tradingAccounts,
    user,
} from "@propfirmcore/db";
import { and, asc, eq, inArray } from "drizzle-orm";
import { attemptKey } from "@/modules/payouts/domain/payout-rail.port.ts";
import type { CreatedAtQuery } from "@/shared/pagination.ts";
import { byCreatedAt, toPage } from "@/shared/pagination.ts";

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

export async function lockPayout(db: Exec, id: string, skipLocked = false) {
    const rows = await db
        .select()
        .from(payouts)
        .where(eq(payouts.id, id))
        .for("update", skipLocked ? { skipLocked: true } : {})
        .limit(1);
    return rows[0];
}

/** A dispute on the account's payment blocks cash leaving the firm. */
export async function paymentDisputed(db: Exec, tradingAccountId: string) {
    const rows = await db
        .select({ id: payments.id })
        .from(payments)
        .where(
            and(
                eq(payments.tradingAccountId, tradingAccountId),
                eq(payments.status, "disputed")
            )
        )
        .limit(1);
    return rows.length > 0;
}

export async function loadOpen(db: Exec, tradingAccountId: string) {
    return await db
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
    page: CreatedAtQuery
) {
    const order = byCreatedAt(payouts, page);
    const rows = await db
        .select()
        .from(payouts)
        .where(
            and(
                filter.userId ? eq(payouts.userId, filter.userId) : undefined,
                filter.tradingAccountId
                    ? eq(payouts.tradingAccountId, filter.tradingAccountId)
                    : undefined,
                order.where
            )
        )
        .orderBy(...order.orderBy)
        .limit(page.limit + 1);
    return toPage(rows, page.limit, order.keyOf);
}

export async function accountOwner(
    db: Db,
    tradingAccountId: string
): Promise<string | undefined> {
    const rows = await db
        .select({ userId: tradingAccounts.userId })
        .from(tradingAccounts)
        .where(eq(tradingAccounts.id, tradingAccountId))
        .limit(1);
    return rows[0]?.userId;
}

/** Every approved payout with its trader and destination copy, oldest first. */
/** The attempt key of the payout the rail knows by `ref`, if any. */
export async function keyForRef(
    db: Exec,
    rail: PayoutRail,
    ref: string
): Promise<string | null> {
    const [p] = await db
        .select({ id: payouts.id, attempt: payouts.attempt })
        .from(payouts)
        .where(and(eq(payouts.rail, rail), eq(payouts.providerRef, ref)))
        .limit(1);
    return p ? attemptKey(p.id, p.attempt) : null;
}

export async function listApprovedForExport(db: Db) {
    return await db
        .select({
            id: payouts.id,
            name: user.name,
            email: user.email,
            tradingAccountId: payouts.tradingAccountId,
            amount: payouts.amount,
            currency: payouts.currency,
            createdAt: payouts.createdAt,
            holderName: payoutDestinationCopies.holderName,
            kind: payoutDestinationCopies.kind,
            details: payoutDestinationCopies.details,
        })
        .from(payouts)
        .innerJoin(user, eq(user.id, payouts.userId))
        .leftJoin(
            payoutDestinationCopies,
            eq(payoutDestinationCopies.payoutId, payouts.id)
        )
        .where(eq(payouts.status, "approved"))
        .orderBy(asc(payouts.createdAt), asc(payouts.id));
}

export interface PayoutExtras {
    destination: {
        kind: "bank" | "crypto";
        label: string;
        holderName: string;
    } | null;
    traderName: string;
}

/** Each payout's masked destination copy and its trader's name, by payout id. */
export async function payoutExtras(
    db: Db,
    list: Payout[]
): Promise<Map<string, PayoutExtras>> {
    if (list.length === 0) {
        return new Map();
    }
    const [copies, names] = await Promise.all([
        db
            .select({
                payoutId: payoutDestinationCopies.payoutId,
                kind: payoutDestinationCopies.kind,
                label: payoutDestinationCopies.label,
                holderName: payoutDestinationCopies.holderName,
            })
            .from(payoutDestinationCopies)
            .where(
                inArray(
                    payoutDestinationCopies.payoutId,
                    list.map((p) => p.id)
                )
            ),
        db
            .select({ id: user.id, name: user.name })
            .from(user)
            .where(inArray(user.id, [...new Set(list.map((p) => p.userId))])),
    ]);
    const copyOf = new Map(copies.map((c) => [c.payoutId, c]));
    const nameOf = new Map(names.map((n) => [n.id, n.name]));
    return new Map(
        list.map((p) => {
            const c = copyOf.get(p.id);
            return [
                p.id,
                {
                    destination: c
                        ? {
                              kind: c.kind,
                              label: c.label,
                              holderName: c.holderName,
                          }
                        : null,
                    traderName: nameOf.get(p.userId) ?? "",
                },
            ];
        })
    );
}
