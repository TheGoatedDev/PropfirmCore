import { createId } from "@paralleldrive/cuid2";
import type { FirmConfig } from "@propfirmcore/contracts/firm";
import { type Db, payouts } from "@propfirmcore/db";
import { onFundedPhase, type Payout } from "@propfirmcore/domain";
import { getBridge } from "@/modules/brokers/index.ts";
import { kycBlocksCash, kycVerifiedOf } from "@/modules/kyc/index.ts";
import { log } from "@/shared/logger.ts";
import {
    availableFor,
    type PayoutResult,
    productPayout,
} from "./payout-rules.ts";
import { loadAccount, loadOpen } from "./payouts.repo.ts";

export async function requestPayout(
    db: Db,
    firm: FirmConfig,
    input: { userId: string; tradingAccountId: string; amount: number },
): Promise<PayoutResult> {
    return db.transaction(async (tx) => {
        const account = await loadAccount(tx, input.tradingAccountId, true);
        if (!account) return { ok: false, error: "not found" };
        if (account.userId !== input.userId)
            return { ok: false, error: "forbidden" };
        if (kycBlocksCash(firm, await kycVerifiedOf(tx, input.userId))) {
            return { ok: false, error: "kyc required" };
        }
        const product = firm.products.find((p) => p.id === account.productId);
        if (
            !product ||
            account.status !== "active" ||
            !onFundedPhase(account, product)
        ) {
            return { ok: false, error: "not funded" };
        }
        const spec = productPayout(firm, account.productId);
        if (!spec) return { ok: false, error: "not funded" };
        const open = await loadOpen(tx, account.id);
        const available = availableFor(account, firm, open);
        if (input.amount > available)
            return { ok: false, error: "amount too high" };
        if (spec.mode === "freezeUntilApproved") {
            const bridge = getBridge(firm, account.brokerId);
            if (!bridge) return { ok: false, error: "unknown bridge" };
            try {
                await bridge.freeze(account);
            } catch (err) {
                log.error({ err, tradingAccountId: account.id });
                return { ok: false, error: "bridge failed" };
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
        };
        await tx.insert(payouts).values(payout);
        log.info({
            payoutId: payout.id,
            tradingAccountId: payout.tradingAccountId,
            amount: payout.amount,
            status: payout.status,
        });
        return { ok: true, payout, tradingAccount: account };
    });
}
