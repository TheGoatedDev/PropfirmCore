import type {
    CommissionEntry,
    Earnings,
} from "@propfirmcore/contracts/affiliates";
import { toMinor } from "@propfirmcore/contracts/shared";
import type { Exec } from "@propfirmcore/db";
import { commissionEntries, commissionPayouts } from "@propfirmcore/db";
import { and, eq, isNull, ne, or, sql } from "drizzle-orm";
import type { CreatedAtQuery } from "@/shared/pagination.ts";
import { byCreatedAt, toPage } from "@/shared/pagination.ts";

/** Unpaid entries a Commission payout counts: not held, not reversed. */
export const payableEntry = and(
    isNull(commissionEntries.payoutId),
    or(
        ne(commissionEntries.kind, "commission"),
        eq(commissionEntries.status, "accrued")
    )
);

const sumOf = (where: ReturnType<typeof and>) =>
    sql<number>`coalesce(sum(${commissionEntries.amount}) filter (where ${where}), 0)`.mapWith(
        Number
    );

/** Ledger totals for one Affiliate, in minor units of `currency`. */
export async function earningsOf(
    db: Exec,
    affiliateId: string,
    currency: string
): Promise<Earnings> {
    const [totals] = await db
        .select({
            accrued: sumOf(
                and(
                    eq(commissionEntries.kind, "commission"),
                    eq(commissionEntries.status, "accrued"),
                    isNull(commissionEntries.payoutId)
                )
            ),
            held: sumOf(
                and(
                    eq(commissionEntries.kind, "commission"),
                    eq(commissionEntries.status, "held")
                )
            ),
            payable: sumOf(payableEntry),
        })
        .from(commissionEntries)
        .where(eq(commissionEntries.affiliateId, affiliateId));
    const [paid] = await db
        .select({
            total: sql<number>`coalesce(sum(${commissionPayouts.amount}), 0)`.mapWith(
                Number
            ),
        })
        .from(commissionPayouts)
        .where(eq(commissionPayouts.affiliateId, affiliateId));
    const minor = (n: number | undefined) => toMinor(n ?? 0, currency);
    return {
        currency: currency.toUpperCase(),
        accrued: minor(totals?.accrued),
        held: minor(totals?.held),
        payable: minor(totals?.payable),
        paid: minor(paid?.total),
    };
}

function entryOut(row: typeof commissionEntries.$inferSelect): CommissionEntry {
    return {
        id: row.id,
        kind: row.kind,
        status: row.status,
        amount: toMinor(row.amount, row.currency),
        currency: row.currency.toUpperCase(),
        rate: row.rate,
        paymentId: row.paymentId,
        note: row.note,
        payoutId: row.payoutId,
        createdAt: row.createdAt.toISOString(),
    };
}

/** One Affiliate's ledger, by creation time. */
export async function listEntries(
    db: Exec,
    affiliateId: string,
    page: CreatedAtQuery
) {
    const order = byCreatedAt(commissionEntries, page);
    const rows = await db
        .select()
        .from(commissionEntries)
        .where(and(eq(commissionEntries.affiliateId, affiliateId), order.where))
        .orderBy(...order.orderBy)
        .limit(page.limit + 1);
    const out = toPage(rows, page.limit, order.keyOf);
    return { data: out.data.map(entryOut), nextCursor: out.nextCursor };
}
