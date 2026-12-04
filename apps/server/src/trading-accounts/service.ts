import { roleHasPermission } from "@propfirmcore/access/server";
import type { Product } from "@propfirmcore/config";
import {
    type Db,
    ruleBreaches,
    tradingAccountFromRow,
    tradingAccounts,
    tradingAccountToRow,
} from "@propfirmcore/db";
import {
    canForceFail,
    canReactivate,
    forceFail,
    forcePass,
    reactivate,
    resyncRuleset,
    type TradingAccount,
    type TradingAccountStatus,
} from "@propfirmcore/domain";
import { and, asc, count, desc, eq, ilike, or, sql } from "drizzle-orm";
import { log } from "../logger.ts";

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

export type StatusChange =
    | { ok: true; account: TradingAccount }
    | { ok: false; error: "not found" | "not active" | "not failed" };

async function saveStatus(db: Db, id: string, next: TradingAccount) {
    await db
        .update(tradingAccounts)
        .set(tradingAccountToRow(next))
        .where(eq(tradingAccounts.id, id));
    log.info({ accountId: id, status: next.status });
}

export async function forceFailAccount(
    db: Db,
    id: string,
): Promise<StatusChange> {
    const account = await getById(db, id);
    if (!account) return { ok: false, error: "not found" };
    if (!canForceFail(account)) return { ok: false, error: "not active" };
    const next = forceFail(account);
    await saveStatus(db, id, next);
    return { ok: true, account: next };
}

export async function reactivateAccount(
    db: Db,
    id: string,
): Promise<StatusChange> {
    const account = await getById(db, id);
    if (!account) return { ok: false, error: "not found" };
    if (!canReactivate(account)) return { ok: false, error: "not failed" };
    const next = reactivate(account);
    await saveStatus(db, id, next);
    return { ok: true, account: next };
}

export async function forcePassAccount(
    db: Db,
    id: string,
): Promise<TradingAccount | null> {
    const account = await getById(db, id);
    if (!account) return null;
    const next = forcePass(account);
    await db
        .update(tradingAccounts)
        .set(tradingAccountToRow(next))
        .where(eq(tradingAccounts.id, id));
    log.info({ accountId: id, status: next.status });
    return next;
}

export async function resyncAccountRuleset(
    db: Db,
    id: string,
    product: Product,
): Promise<TradingAccount | null> {
    const account = await getById(db, id);
    if (!account) return null;
    const next = resyncRuleset(account, product);
    await db
        .update(tradingAccounts)
        .set(tradingAccountToRow(next))
        .where(eq(tradingAccounts.id, id));
    log.info({ accountId: id, resync: true });
    return next;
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
