import type { FirmConfig } from "@propfirmcore/contracts/firm";
import {
    type Db,
    payouts,
    tradingAccounts,
    tradingAccountToRow,
} from "@propfirmcore/db";
import type { Payout, TradingAccount } from "@propfirmcore/domain";
import { eq } from "drizzle-orm";
import { getBridge } from "@/modules/brokers/index.ts";
import { log } from "@/shared/logger.ts";
import { type PayoutResult, productPayout } from "./payout-rules.ts";
import { loadAccount, lockPayout } from "./payouts.repo.ts";

export async function rejectPayout(
    db: Db,
    firm: FirmConfig,
    payoutId: string,
): Promise<PayoutResult> {
    // ponytail: row lock held during bridge HTTP, outbox/NAK if payout volume hurts
    return db.transaction(async (tx) => {
        const payout = await lockPayout(tx, payoutId);
        if (!payout) return { ok: false, error: "not found" };
        if (payout.status === "paid")
            return { ok: false, error: "already paid" };
        if (payout.status === "rejected") {
            const account = await loadAccount(tx, payout.tradingAccountId);
            return { ok: true, payout, tradingAccount: account };
        }
        if (payout.status === "pending") {
            const account = await loadAccount(
                tx,
                payout.tradingAccountId,
                true,
            );
            if (!account) return { ok: false, error: "not found" };
            const spec = productPayout(firm, account.productId);
            if (spec?.mode === "freezeUntilApproved") {
                const bridge = getBridge(firm, account.brokerId);
                if (!bridge) return { ok: false, error: "unknown bridge" };
                try {
                    await bridge.unfreeze(account);
                } catch (err) {
                    log.error({ err, payoutId });
                    return { ok: false, error: "bridge failed" };
                }
            }
            const next: Payout = {
                ...payout,
                status: "rejected",
                reason: "admin",
            };
            await tx
                .update(payouts)
                .set({ status: "rejected", reason: "admin" })
                .where(eq(payouts.id, payoutId));
            log.info({
                payoutId,
                tradingAccountId: payout.tradingAccountId,
                amount: payout.amount,
                status: "rejected",
                reason: "admin",
            });
            return { ok: true, payout: next, tradingAccount: account };
        }
        const account = await loadAccount(tx, payout.tradingAccountId, true);
        if (!account) return { ok: false, error: "not found" };
        const bridge = getBridge(firm, account.brokerId);
        if (!bridge) return { ok: false, error: "unknown bridge" };
        let nextAccount: TradingAccount;
        try {
            nextAccount = await bridge.deposit(account, payout.amount);
        } catch (err) {
            log.error({ err, payoutId });
            return { ok: false, error: "bridge failed" };
        }
        const next: Payout = { ...payout, status: "rejected", reason: "admin" };
        await tx
            .update(payouts)
            .set({ status: "rejected", reason: "admin" })
            .where(eq(payouts.id, payoutId));
        await tx
            .update(tradingAccounts)
            .set(tradingAccountToRow(nextAccount))
            .where(eq(tradingAccounts.id, account.id));
        log.info({
            payoutId,
            tradingAccountId: payout.tradingAccountId,
            amount: payout.amount,
            status: "rejected",
            reason: "admin",
        });
        return { ok: true, payout: next, tradingAccount: nextAccount };
    });
}
