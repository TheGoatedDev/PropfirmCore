import { roleHasPermission } from "@propfirmcore/access/server";
import type { KycAdminView, KycProvider } from "@propfirmcore/contracts/kyc";
import type {
    TradingAccount,
    TradingAccountStatus,
} from "@propfirmcore/contracts/trading-accounts";
import type { Db } from "@propfirmcore/db";
import {
    fills,
    ruleBreaches,
    snapshots,
    tradingAccountFromRow,
    tradingAccounts,
    user,
} from "@propfirmcore/db";
import type { SQL } from "drizzle-orm";
import { and, asc, count, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { kycDashboardUrl } from "@/modules/kyc/infrastructure/kyc-dashboard.ts";
import type { CursorQuery } from "@/shared/pagination.ts";
import { afterCursor, orderOf, toPage } from "@/shared/pagination.ts";

const sortColumns = {
    id: tradingAccounts.id,
    status: tradingAccounts.status,
    equity: tradingAccounts.equity,
    productId: tradingAccounts.productId,
    userId: tradingAccounts.userId,
} as const;

export type AccountListSort =
    | keyof typeof sortColumns
    | `-${keyof typeof sortColumns}`;

export async function listAccounts(
    db: Db,
    input: {
        who: { id: string; role: string };
        /** Without the list Permission, only accounts on these Products. */
        ownProductIds?: string[];
        page: number;
        pageSize: number;
        q?: string;
        sort: AccountListSort;
        status?: TradingAccountStatus;
    }
): Promise<{ data: TradingAccount[]; total: number }> {
    const parts: (SQL | undefined)[] = [];
    if (!roleHasPermission(input.who.role, "tradingAccount", "list")) {
        parts.push(eq(tradingAccounts.userId, input.who.id));
        if (input.ownProductIds) {
            parts.push(inArray(tradingAccounts.productId, input.ownProductIds));
        }
    }
    const q = input.q?.trim();
    if (q) {
        const pattern = `%${q}%`;
        parts.push(
            or(
                ilike(tradingAccounts.id, pattern),
                sql`${tradingAccounts.status}::text ilike ${pattern}`
            )
        );
    }
    if (input.status) {
        parts.push(eq(tradingAccounts.status, input.status));
    }
    const where = parts.length ? and(...parts) : undefined;
    const order = orderOf(input.sort, sortColumns);
    const [rows, totals] = await Promise.all([
        db
            .select()
            .from(tradingAccounts)
            .where(where)
            .orderBy(order, asc(tradingAccounts.id))
            .limit(input.pageSize)
            .offset((input.page - 1) * input.pageSize),
        db.select({ n: count() }).from(tradingAccounts).where(where),
    ]);
    return {
        data: rows.map(tradingAccountFromRow),
        total: totals[0]?.n ?? 0,
    };
}

/** One user's trading accounts, by id, a cursor page at a time. */
export async function listUserAccounts(
    db: Db,
    userId: string,
    page: CursorQuery & { status?: TradingAccountStatus },
    /** When given, only accounts on these Products. */
    productIds?: string[]
) {
    const rows = await db
        .select()
        .from(tradingAccounts)
        .where(
            and(
                eq(tradingAccounts.userId, userId),
                productIds
                    ? inArray(tradingAccounts.productId, productIds)
                    : undefined,
                page.status
                    ? eq(tradingAccounts.status, page.status)
                    : undefined,
                afterCursor([tradingAccounts.id], page.cursor)
            )
        )
        .orderBy(asc(tradingAccounts.id))
        .limit(page.limit + 1);
    return toPage(rows.map(tradingAccountFromRow), page.limit, (a) => [a.id]);
}

export async function getById(
    db: Db,
    id: string
): Promise<TradingAccount | null> {
    const rows = await db
        .select()
        .from(tradingAccounts)
        .where(eq(tradingAccounts.id, id))
        .limit(1);
    return rows[0] ? tradingAccountFromRow(rows[0]) : null;
}

const breachKey = [
    ruleBreaches.ts,
    ruleBreaches.phaseIndex,
    ruleBreaches.ruleId,
    ruleBreaches.subjectId,
];

export async function listBreaches(
    db: Db,
    accountId: string,
    includeFlags: boolean,
    page: CursorQuery
) {
    const rows = await db
        .select()
        .from(ruleBreaches)
        .where(
            and(
                eq(ruleBreaches.tradingAccountId, accountId),
                includeFlags ? undefined : eq(ruleBreaches.severity, "warn"),
                afterCursor(breachKey, page.cursor)
            )
        )
        .orderBy(...breachKey.map((c) => asc(c)))
        .limit(page.limit + 1);
    return toPage(rows, page.limit, (r) => [
        r.ts,
        r.phaseIndex,
        r.ruleId,
        r.subjectId,
    ]);
}

export async function listFills(db: Db, accountId: string, page: CursorQuery) {
    const key = [fills.ts, fills.externalId];
    const rows = await db
        .select()
        .from(fills)
        .where(
            and(
                eq(fills.tradingAccountId, accountId),
                afterCursor(key, page.cursor)
            )
        )
        .orderBy(...key.map((c) => asc(c)))
        .limit(page.limit + 1);
    return toPage(rows, page.limit, (r) => [r.ts, r.externalId]);
}

export async function listSnapshots(
    db: Db,
    accountId: string,
    page: CursorQuery
) {
    const key = [snapshots.ts, snapshots.externalId];
    const rows = await db
        .select()
        .from(snapshots)
        .where(
            and(
                eq(snapshots.tradingAccountId, accountId),
                afterCursor(key, page.cursor)
            )
        )
        .orderBy(...key.map((c) => asc(c)))
        .limit(page.limit + 1);
    return toPage(rows, page.limit, (r) => [r.ts, r.externalId]);
}

export async function kycByUserIds(db: Db, userIds: string[]) {
    const ids = [...new Set(userIds)];
    if (ids.length === 0) {
        return new Map<string, KycAdminView>();
    }
    const rows = await db
        .select({
            id: user.id,
            kycStatus: user.kycStatus,
            kycLastError: user.kycLastError,
            kycProvider: user.kycProvider,
            kycProviderRef: user.kycProviderRef,
        })
        .from(user)
        .where(inArray(user.id, ids));
    return new Map(
        rows.map(({ id, ...k }) => [
            id,
            {
                ...k,
                kycProvider: k.kycProvider as KycProvider | null,
                kycDashboardUrl: kycDashboardUrl(
                    k.kycProvider,
                    k.kycProviderRef
                ),
            },
        ])
    );
}
