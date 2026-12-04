import { roleHasPermission } from "@propfirmcore/access/server";
import {
    type Db,
    fills,
    ruleBreaches,
    snapshots,
    tradingAccountFromRow,
    tradingAccounts,
    user,
} from "@propfirmcore/db";
import type {
    TradingAccount,
    TradingAccountStatus,
} from "@propfirmcore/domain";
import {
    and,
    asc,
    count,
    desc,
    eq,
    ilike,
    inArray,
    or,
    sql,
} from "drizzle-orm";

const sortColumns = {
    id: tradingAccounts.id,
    status: tradingAccounts.status,
    equity: tradingAccounts.equity,
    productId: tradingAccounts.productId,
    userId: tradingAccounts.userId,
} as const;

export type AccountListSort = keyof typeof sortColumns;

export async function listAccounts(
    db: Db,
    input: {
        who: { id: string; role: string };
        page: number;
        pageSize: number;
        q?: string;
        sort?: AccountListSort;
        order: "asc" | "desc";
        status?: TradingAccountStatus;
    },
): Promise<{ items: TradingAccount[]; total: number }> {
    const parts = [];
    if (!roleHasPermission(input.who.role, "tradingAccount", "list")) {
        parts.push(eq(tradingAccounts.userId, input.who.id));
    }
    const q = input.q?.trim();
    if (q) {
        const pattern = `%${q}%`;
        parts.push(
            or(
                ilike(tradingAccounts.id, pattern),
                sql`${tradingAccounts.status}::text ilike ${pattern}`,
            ),
        );
    }
    if (input.status) parts.push(eq(tradingAccounts.status, input.status));
    const where = parts.length ? and(...parts) : undefined;
    const col = sortColumns[input.sort ?? "id"];
    const order = input.order === "desc" ? desc(col) : asc(col);
    const [rows, totals] = await Promise.all([
        db
            .select()
            .from(tradingAccounts)
            .where(where)
            .orderBy(order)
            .limit(input.pageSize)
            .offset((input.page - 1) * input.pageSize),
        db.select({ n: count() }).from(tradingAccounts).where(where),
    ]);
    return {
        items: rows.map(tradingAccountFromRow),
        total: totals[0]?.n ?? 0,
    };
}

export async function getById(
    db: Db,
    id: string,
): Promise<TradingAccount | null> {
    const rows = await db
        .select()
        .from(tradingAccounts)
        .where(eq(tradingAccounts.id, id))
        .limit(1);
    return rows[0] ? tradingAccountFromRow(rows[0]) : null;
}

export async function listBreaches(
    db: Db,
    accountId: string,
    includeFlags: boolean,
) {
    const rows = await db
        .select()
        .from(ruleBreaches)
        .where(eq(ruleBreaches.tradingAccountId, accountId));
    return includeFlags ? rows : rows.filter((r) => r.severity === "warn");
}

export function listFills(db: Db, accountId: string) {
    return db.select().from(fills).where(eq(fills.tradingAccountId, accountId));
}

export function listSnapshots(db: Db, accountId: string) {
    return db
        .select()
        .from(snapshots)
        .where(eq(snapshots.tradingAccountId, accountId));
}

export async function kycByUserIds(db: Db, userIds: string[]) {
    const ids = [...new Set(userIds)];
    if (ids.length === 0) return new Map<string, boolean>();
    const rows = await db
        .select({ id: user.id, kycVerified: user.kycVerified })
        .from(user)
        .where(inArray(user.id, ids));
    return new Map(rows.map((r) => [r.id, r.kycVerified]));
}
