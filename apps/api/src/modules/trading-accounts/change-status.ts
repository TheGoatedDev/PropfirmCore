import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type { TradingAccount } from "@propfirmcore/contracts/trading-accounts";
import type { Db } from "@propfirmcore/db";
import { tradingAccounts, tradingAccountToRow } from "@propfirmcore/db";
import {
    canForceFail,
    canReactivate,
    forceFail,
    forcePass,
    reactivate,
    resyncRuleset,
} from "@propfirmcore/domain";
import { event } from "@propfirmcore/telemetry";
import { eq } from "drizzle-orm";
import { err, ok, ResultAsync } from "neverthrow";
import { getById } from "./trading-accounts.queries.ts";

async function saveStatus(db: Db, id: string, next: TradingAccount) {
    await db
        .update(tradingAccounts)
        .set(tradingAccountToRow(next))
        .where(eq(tradingAccounts.id, id));
    event.set({
        "app.trading_account.id": id,
        "app.trading_account.status": next.status,
    });
}

export function forceFailAccount(
    db: Db,
    id: string
): ResultAsync<TradingAccount, "not_found" | "not_active"> {
    return new ResultAsync(
        (async () => {
            const account = await getById(db, id);
            if (!account) {
                return err("not_found" as const);
            }
            if (!canForceFail(account)) {
                return err("not_active" as const);
            }
            const next = forceFail(account);
            await saveStatus(db, id, next);
            return ok(next);
        })()
    );
}

export function reactivateAccount(
    db: Db,
    id: string
): ResultAsync<TradingAccount, "not_found" | "not_failed"> {
    return new ResultAsync(
        (async () => {
            const account = await getById(db, id);
            if (!account) {
                return err("not_found" as const);
            }
            if (!canReactivate(account)) {
                return err("not_failed" as const);
            }
            const next = reactivate(account);
            await saveStatus(db, id, next);
            return ok(next);
        })()
    );
}

export function forcePassAccount(
    db: Db,
    id: string
): ResultAsync<TradingAccount, "not_found"> {
    return new ResultAsync(
        (async () => {
            const account = await getById(db, id);
            if (!account) {
                return err("not_found" as const);
            }
            const next = forcePass(account);
            await saveStatus(db, id, next);
            return ok(next);
        })()
    );
}

export function resyncAccountRuleset(
    db: Db,
    firm: FirmConfig,
    id: string
): ResultAsync<TradingAccount, "not_found"> {
    return new ResultAsync(
        (async () => {
            const account = await getById(db, id);
            if (!account) {
                return err("not_found" as const);
            }
            const product = firm.products.find(
                (p) => p.id === account.productId
            );
            if (!product) {
                return err("not_found" as const);
            }
            const next = resyncRuleset(account, product);
            await db
                .update(tradingAccounts)
                .set(tradingAccountToRow(next))
                .where(eq(tradingAccounts.id, id));
            event.set({
                "app.trading_account.id": id,
                "app.trading_account.status": next.status,
            });
            return ok(next);
        })()
    );
}
