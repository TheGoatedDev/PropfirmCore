import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type { Payout } from "@propfirmcore/contracts/payouts";
import type { TradingAccount } from "@propfirmcore/contracts/trading-accounts";
import type { Db } from "@propfirmcore/db";
import {
    payouts,
    tradingAccounts,
    tradingAccountToRow,
} from "@propfirmcore/db";
import { onUncoverableFor } from "@propfirmcore/domain";
import { businessSpan, event } from "@propfirmcore/telemetry";
import { eq } from "drizzle-orm";
import { err, ok, ResultAsync } from "neverthrow";
import type { BridgeOf } from "@/modules/brokers/index.ts";
import { kycBlocksCash, kycVerifiedOf } from "@/modules/kyc/index.ts";
import type {
    PayoutDone,
    PayoutError,
} from "@/modules/payouts/domain/payout-rules.ts";
import { availableFor } from "@/modules/payouts/domain/payout-rules.ts";
import {
    loadAccount,
    loadOpen,
    lockPayout,
} from "@/modules/payouts/infrastructure/payouts.repo.ts";

export function approvePayout(
    db: Db,
    firm: FirmConfig,
    bridgeOf: BridgeOf,
    payoutId: string
): ResultAsync<PayoutDone, PayoutError> {
    // ponytail: row lock held during bridge HTTP, outbox/NAK if payout volume hurts
    return new ResultAsync(
        businessSpan("payout approve", () =>
            db.transaction(async (tx) => {
                const payout = await lockPayout(tx, payoutId);
                if (!payout) {
                    return err("not_found" as const);
                }
                if (payout.status !== "pending") {
                    return err("not_pending" as const);
                }
                if (
                    kycBlocksCash(firm, await kycVerifiedOf(tx, payout.userId))
                ) {
                    return err("kyc_required" as const);
                }
                const account = await loadAccount(
                    tx,
                    payout.tradingAccountId,
                    true
                );
                if (!account) {
                    return err("not_found" as const);
                }
                const bridge = bridgeOf(account.brokerId);
                if (!bridge) {
                    return err("unknown_bridge" as const);
                }
                const product = firm.products.find(
                    (p) => p.id === account.productId
                );
                if (!product) {
                    return err("unknown_product" as const);
                }
                const open = await loadOpen(tx, account.id);
                const available = availableFor(account, firm, open, payout.id);
                if (payout.amount > available) {
                    if (onUncoverableFor(firm, product) === "autoReject") {
                        if (product.payout?.mode === "freezeUntilApproved") {
                            try {
                                await bridge.unfreeze(account);
                            } catch (cause) {
                                event.exception(cause);
                                return err("bridge_failed" as const);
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
                        event.set({
                            "app.payout.id": payoutId,
                            "app.trading_account.id": payout.tradingAccountId,
                            "app.payout.status": "rejected",
                            "app.payout.reason": "uncoverable",
                        });
                        return ok({
                            payout: rejected,
                            tradingAccount: account,
                        });
                    }
                    return err("uncoverable" as const);
                }
                let nextAccount: TradingAccount;
                try {
                    nextAccount = await bridge.withdraw(account, payout.amount);
                } catch (cause) {
                    event.exception(cause);
                    return err("bridge_failed" as const);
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
                    } catch (cause) {
                        event.exception(cause);
                    }
                }
                event.set({
                    "app.payout.id": payoutId,
                    "app.trading_account.id": payout.tradingAccountId,
                    "app.payout.status": "approved",
                });
                return ok({ payout: nextPayout, tradingAccount: nextAccount });
            })
        )
    );
}
