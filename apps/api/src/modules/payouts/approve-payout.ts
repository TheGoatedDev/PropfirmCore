import type { FirmConfig } from "@propfirmcore/contracts/firm";
import {
    type Db,
    payouts,
    tradingAccounts,
    tradingAccountToRow,
} from "@propfirmcore/db";
import {
    onUncoverableFor,
    type Payout,
    type TradingAccount,
} from "@propfirmcore/domain";
import { eq } from "drizzle-orm";
import { getBridge } from "@/modules/brokers/index.ts";
import { kycBlocksCash, kycVerifiedOf } from "@/modules/kyc/index.ts";
import { log } from "@/shared/logger.ts";
import { availableFor, type PayoutResult } from "./payout-rules.ts";
import { loadAccount, loadOpen, lockPayout } from "./payouts.repo.ts";

export async function approvePayout(
    db: Db,
    firm: FirmConfig,
    payoutId: string,
): Promise<PayoutResult> {
    // ponytail: row lock held during bridge HTTP, outbox/NAK if payout volume hurts
    return db.transaction(async (tx) => {
        const payout = await lockPayout(tx, payoutId);
        if (!payout) return { ok: false, error: "not found" };
        if (payout.status !== "pending")
            return { ok: false, error: "not pending" };
        if (kycBlocksCash(firm, await kycVerifiedOf(tx, payout.userId))) {
            return { ok: false, error: "kyc required" };
        }
        const account = await loadAccount(tx, payout.tradingAccountId, true);
        if (!account) return { ok: false, error: "not found" };
        const bridge = getBridge(firm, account.brokerId);
        if (!bridge) return { ok: false, error: "unknown bridge" };
        const product = firm.products.find((p) => p.id === account.productId);
        if (!product) return { ok: false, error: "unknown product" };
        const open = await loadOpen(tx, account.id);
        const available = availableFor(account, firm, open, payout.id);
        if (payout.amount > available) {
            if (onUncoverableFor(firm, product) === "autoReject") {
                if (product.payout?.mode === "freezeUntilApproved") {
                    try {
                        await bridge.unfreeze(account);
                    } catch (err) {
                        log.error({ err, payoutId });
                        return { ok: false, error: "bridge failed" };
                    }
                }
                const rejected: Payout = {
                    ...payout,
                    status: "rejected",
                    reason: "uncoverable",
                };
                await tx
                    .update(payouts)
                    .set({ status: "rejected", reason: "uncoverable" })
                    .where(eq(payouts.id, payoutId));
                log.info({
                    payoutId,
                    tradingAccountId: payout.tradingAccountId,
                    amount: payout.amount,
                    status: "rejected",
                    reason: "uncoverable",
                });
                return { ok: true, payout: rejected, tradingAccount: account };
            }
            return { ok: false, error: "uncoverable" };
        }
        let nextAccount: TradingAccount;
        try {
            nextAccount = await bridge.withdraw(account, payout.amount);
        } catch (err) {
            log.error({ err, payoutId });
            return { ok: false, error: "bridge failed" };
        }
        const nextPayout: Payout = {
            ...payout,
            status: "approved",
            reason: null,
        };
        await tx
            .update(payouts)
            .set({ status: "approved", reason: null })
            .where(eq(payouts.id, payoutId));
        await tx
            .update(tradingAccounts)
            .set(tradingAccountToRow(nextAccount))
            .where(eq(tradingAccounts.id, account.id));
        if (product.payout?.mode === "freezeUntilApproved") {
            try {
                await bridge.unfreeze(nextAccount);
            } catch (err) {
                log.error({ err, payoutId });
            }
        }
        log.info({
            payoutId,
            tradingAccountId: payout.tradingAccountId,
            amount: payout.amount,
            status: "approved",
        });
        return { ok: true, payout: nextPayout, tradingAccount: nextAccount };
    });
}
