import { createId } from "@paralleldrive/cuid2";
import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type { Payout } from "@propfirmcore/contracts/payouts";
import type { Db } from "@propfirmcore/db";
import { payouts } from "@propfirmcore/db";
import { onFundedPhase } from "@propfirmcore/domain";
import { event } from "@propfirmcore/telemetry";
import { err, ok, ResultAsync } from "neverthrow";
import type { BridgeOf } from "@/modules/brokers/index.ts";
import { kycBlocksCash, kycVerifiedOf } from "@/modules/kyc/index.ts";
import type {
    PayoutDone,
    PayoutError,
} from "@/modules/payouts/domain/payout-rules.ts";
import {
    availableFor,
    productPayout,
} from "@/modules/payouts/domain/payout-rules.ts";
import {
    loadAccount,
    loadOpen,
} from "@/modules/payouts/infrastructure/payouts.repo.ts";

export function requestPayout(
    db: Db,
    firm: FirmConfig,
    bridgeOf: BridgeOf,
    input: { userId: string; tradingAccountId: string; amount: number }
): ResultAsync<PayoutDone, PayoutError> {
    return new ResultAsync(
        db.transaction(async (tx) => {
            const account = await loadAccount(tx, input.tradingAccountId, true);
            if (!account) {
                return err("not_found" as const);
            }
            if (account.userId !== input.userId) {
                return err("forbidden" as const);
            }
            if (kycBlocksCash(firm, await kycVerifiedOf(tx, input.userId))) {
                return err("kyc_required" as const);
            }
            const product = firm.products.find(
                (p) => p.id === account.productId
            );
            if (
                !product ||
                account.status !== "active" ||
                !onFundedPhase(account, product)
            ) {
                return err("not_funded" as const);
            }
            const spec = productPayout(firm, account.productId);
            if (!spec) {
                return err("not_funded" as const);
            }
            const open = await loadOpen(tx, account.id);
            const available = availableFor(account, firm, open);
            if (input.amount > available) {
                return err("amount_too_high" as const);
            }
            if (spec.mode === "freezeUntilApproved") {
                const bridge = bridgeOf(account.brokerId);
                if (!bridge) {
                    return err("unknown_bridge" as const);
                }
                try {
                    await bridge.freeze(account);
                } catch (cause) {
                    event.exception(cause);
                    return err("bridge_failed" as const);
                }
            }
            const payout: Payout = {
                id: createId(),
                userId: account.userId,
                tradingAccountId: account.id,
                amount: input.amount,
                currency: firm.checkout.currency,
                status: "pending",
                reason: null,
                createdAt: new Date(),
            };
            await tx.insert(payouts).values(payout);
            event.set({
                "app.payout.id": payout.id,
                "app.trading_account.id": payout.tradingAccountId,
                "app.payout.status": payout.status,
            });
            return ok({ payout, tradingAccount: account });
        })
    );
}
