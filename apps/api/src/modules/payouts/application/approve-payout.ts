import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type { Payout } from "@propfirmcore/contracts/payouts";
import type { TradingAccount } from "@propfirmcore/contracts/trading-accounts";
import type { Db, Tx } from "@propfirmcore/db";
import {
    payouts,
    tradingAccounts,
    tradingAccountToRow,
} from "@propfirmcore/db";
import { onFundedPhase, onUncoverableFor } from "@propfirmcore/domain";
import { businessSpan, event } from "@propfirmcore/telemetry";
import { eq } from "drizzle-orm";
import type { Result } from "neverthrow";
import { err, ok, ResultAsync } from "neverthrow";
import type { Bridge, BridgeOf } from "@/modules/brokers/index.ts";
import { kycBlocksCash, kycVerifiedOf } from "@/modules/kyc/index.ts";
import type {
    PayoutDone,
    PayoutError,
} from "@/modules/payouts/domain/payout-rules.ts";
import {
    availableFor,
    productPayout,
    staysFrozen,
} from "@/modules/payouts/domain/payout-rules.ts";
import {
    loadAccount,
    loadOpen,
    lockPayout,
    paymentDisputed,
} from "@/modules/payouts/infrastructure/payouts.repo.ts";
import { bridgeCall } from "./bridge-call.ts";

type Product = FirmConfig["products"][number];
type LockedPayout = NonNullable<Awaited<ReturnType<typeof lockPayout>>>;

/** A payout the account cannot cover: auto-reject it if the firm says so. */
async function rejectUncoverable(
    tx: Tx,
    firm: FirmConfig,
    product: Product,
    bridge: Bridge,
    account: TradingAccount,
    payout: LockedPayout,
    open: Payout[]
): Promise<Result<PayoutDone, PayoutError>> {
    if (onUncoverableFor(firm, product) !== "autoReject") {
        return err("uncoverable" as const);
    }
    if (
        product.payout?.mode === "freezeUntilApproved" &&
        !staysFrozen(firm, product.id, open, payout.id)
    ) {
        const unfrozen = await bridgeCall(() => bridge.unfreeze(account));
        if (unfrozen.isErr()) {
            return err(unfrozen.error);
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
        .where(eq(payouts.id, payout.id));
    event.set({
        "app.payout.id": payout.id,
        "app.trading_account.id": payout.tradingAccountId,
        "app.payout.status": "rejected",
        "app.payout.reason": "uncoverable",
    });
    return ok({
        payout: rejected,
        tradingAccount: account,
    });
}

/**
 * Step 1: check the payout and record the intent to withdraw. Commits
 * `withdrawing` before any money moves, so a lost commit after the broker
 * call is never mistaken for a pending payout. Returns null once withdrawing.
 */
async function intentIn(
    tx: Tx,
    firm: FirmConfig,
    bridgeOf: BridgeOf,
    payoutId: string
): Promise<Result<PayoutDone | null, PayoutError>> {
    const payout = await lockPayout(tx, payoutId);
    if (!payout) {
        return err("not_found" as const);
    }
    // The broker may already hold this withdraw: finish it, checks were passed.
    if (payout.status === "withdrawing") {
        return ok(null);
    }
    if (payout.status !== "pending") {
        return err("not_pending" as const);
    }
    if (kycBlocksCash(firm, await kycVerifiedOf(tx, payout.userId))) {
        return err("kyc_required" as const);
    }
    const account = await loadAccount(tx, payout.tradingAccountId, true);
    if (!account) {
        return err("not_found" as const);
    }
    const bridge = bridgeOf(account.brokerId);
    if (!bridge) {
        return err("unknown_bridge" as const);
    }
    const product = firm.products.find((p) => p.id === account.productId);
    if (!product) {
        return err("unknown_product" as const);
    }
    // The account may have failed, or its payment been disputed, since the request.
    if (account.status !== "active" || !onFundedPhase(account, product)) {
        return err("not_funded" as const);
    }
    if (await paymentDisputed(tx, account.id)) {
        return err("payment_disputed" as const);
    }
    const open = await loadOpen(tx, account.id);
    const available = availableFor(account, firm, open, payout.id);
    if (payout.amount > available) {
        return rejectUncoverable(
            tx,
            firm,
            product,
            bridge,
            account,
            payout,
            open
        );
    }
    await tx
        .update(payouts)
        .set({ status: "withdrawing", reason: null })
        .where(eq(payouts.id, payoutId));
    return ok(null);
}

/**
 * Step 2: send the keyed withdraw and commit `approved`. A failure leaves the
 * payout withdrawing; approving again, or the sweeper, resends the same key.
 * `skipLocked` returns null when another run holds the payout.
 */
export async function finishIn(
    tx: Tx,
    firm: FirmConfig,
    bridgeOf: BridgeOf,
    payoutId: string,
    skipLocked = false
): Promise<Result<PayoutDone | null, PayoutError>> {
    const payout = await lockPayout(tx, payoutId, skipLocked);
    if (!payout) {
        return skipLocked ? ok(null) : err("not_found" as const);
    }
    const account = await loadAccount(tx, payout.tradingAccountId, true);
    if (!account) {
        return err("not_found" as const);
    }
    // Another run finished it first.
    if (payout.status === "approved") {
        return ok({ payout, tradingAccount: account });
    }
    if (payout.status !== "withdrawing") {
        return err("not_pending" as const);
    }
    const bridge = bridgeOf(account.brokerId);
    if (!bridge) {
        return err("unknown_bridge" as const);
    }
    const withdrawn = await bridgeCall(() =>
        bridge.withdraw(account, payout.amount, `payout-${payout.id}-withdraw`)
    );
    if (withdrawn.isErr()) {
        return err(withdrawn.error);
    }
    const nextAccount = withdrawn.value;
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
        // Snapshots taken before this money move are not net of it: drop them.
        .set({
            ...tradingAccountToRow(nextAccount),
            lastSnapshotAt: new Date(),
        })
        .where(eq(tradingAccounts.id, account.id));
    const open = await loadOpen(tx, account.id);
    if (
        productPayout(firm, account.productId)?.mode ===
            "freezeUntilApproved" &&
        !staysFrozen(firm, account.productId, open, payout.id)
    ) {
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
}

export function approvePayout(
    db: Db,
    firm: FirmConfig,
    bridgeOf: BridgeOf,
    payoutId: string
): ResultAsync<PayoutDone, PayoutError> {
    // ponytail: row lock held during bridge HTTP, outbox/NAK if payout volume hurts
    return new ResultAsync(
        businessSpan("payout approve", async () => {
            const intent = await db.transaction((tx) =>
                intentIn(tx, firm, bridgeOf, payoutId)
            );
            if (intent.isErr() || intent.value) {
                return intent as Result<PayoutDone, PayoutError>;
            }
            const done = await db.transaction((tx) =>
                finishIn(tx, firm, bridgeOf, payoutId)
            );
            return done as Result<PayoutDone, PayoutError>;
        })
    );
}
