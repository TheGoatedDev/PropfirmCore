import type { FirmConfig } from "@propfirmcore/contracts/firm";
import {
    type Db,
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
} from "@propfirmcore/domain";
import { eq } from "drizzle-orm";
import { log } from "@/shared/logger.ts";
import { getById } from "./trading-accounts.queries.ts";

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
    firm: FirmConfig,
    id: string,
): Promise<TradingAccount | null> {
    const account = await getById(db, id);
    if (!account) return null;
    const product = firm.products.find((p) => p.id === account.productId);
    if (!product) return null;
    const next = resyncRuleset(account, product);
    await db
        .update(tradingAccounts)
        .set(tradingAccountToRow(next))
        .where(eq(tradingAccounts.id, id));
    log.info({ accountId: id, resync: true });
    return next;
}
