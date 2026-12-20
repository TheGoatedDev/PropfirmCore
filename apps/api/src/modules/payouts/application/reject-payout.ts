import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type { Payout } from "@propfirmcore/contracts/payouts";
import type { TradingAccount } from "@propfirmcore/contracts/trading-accounts";
import type { Db, Tx } from "@propfirmcore/db";
import {
    payouts,
    tradingAccounts,
    tradingAccountToRow,
} from "@propfirmcore/db";
import { event } from "@propfirmcore/telemetry";
import { eq } from "drizzle-orm";
import type { Result } from "neverthrow";
import { err, ok, ResultAsync } from "neverthrow";
import type { BridgeOf } from "@/modules/brokers/index.ts";
import type {
    PayoutDone,
    PayoutError,
} from "@/modules/payouts/domain/payout-rules.ts";
import {
    productPayout,
    staysFrozen,
} from "@/modules/payouts/domain/payout-rules.ts";
import {
    loadAccount,
    loadOpen,
    lockPayout,
} from "@/modules/payouts/infrastructure/payouts.repo.ts";

/** Reject inside the transaction that holds the payout row lock. */
async function rejectIn(
    tx: Tx,
    firm: FirmConfig,
    bridgeOf: BridgeOf,
    payoutId: string
): Promise<Result<PayoutDone, PayoutError>> {
    const payout = await lockPayout(tx, payoutId);
    if (!payout) {
        return err("not_found" as const);
    }
    if (payout.status === "paid") {
        return err("already_paid" as const);
    }
    // The rail may still pay it: reject only once it reports back as failed.
    if (payout.status === "sending") {
        return err("payout_sending" as const);
    }
    if (payout.status === "rejected") {
        const account = await loadAccount(tx, payout.tradingAccountId);
        return ok({ payout, tradingAccount: account });
    }
    if (payout.status === "pending") {
        const account = await loadAccount(tx, payout.tradingAccountId, true);
        if (!account) {
            return err("not_found" as const);
        }
        const spec = productPayout(firm, account.productId);
        const open = await loadOpen(tx, account.id);
        if (
            spec?.mode === "freezeUntilApproved" &&
            !staysFrozen(firm, account.productId, open, payout.id)
        ) {
            const bridge = bridgeOf(account.brokerId);
            if (!bridge) {
                return err("unknown_bridge" as const);
            }
            try {
                await bridge.unfreeze(account);
            } catch (cause) {
                event.exception(cause);
                return err("bridge_failed" as const);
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
        event.set({
            "app.payout.id": payoutId,
            "app.trading_account.id": payout.tradingAccountId,
            "app.payout.status": "rejected",
            "app.payout.reason": "admin",
        });
        return ok({ payout: next, tradingAccount: account });
    }
    return depositBackIn(tx, firm, bridgeOf, payout);
}

/** Reject an approved or withdrawing payout: put its money back in the book. */
async function depositBackIn(
    tx: Tx,
    firm: FirmConfig,
    bridgeOf: BridgeOf,
    payout: Payout
): Promise<Result<PayoutDone, PayoutError>> {
    const payoutId = payout.id;
    const account = await loadAccount(tx, payout.tradingAccountId, true);
    if (!account) {
        return err("not_found" as const);
    }
    const bridge = bridgeOf(account.brokerId);
    if (!bridge) {
        return err("unknown_bridge" as const);
    }
    let nextAccount: TradingAccount;
    try {
        // Withdrawing: the broker may or may not hold the withdraw. Resend it by
        // key so it surely has, then deposit it back: net zero either way.
        const out =
            payout.status === "withdrawing"
                ? await bridge.withdraw(
                      account,
                      payout.amount,
                      `payout-${payout.id}-withdraw`
                  )
                : account;
        nextAccount = await bridge.deposit(
            out,
            payout.amount,
            `payout-${payout.id}-deposit`
        );
    } catch (cause) {
        event.exception(cause);
        return err("bridge_failed" as const);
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
    await tx
        .update(tradingAccounts)
        // Snapshots taken before this money move are not net of it: drop them.
        .set({
            ...tradingAccountToRow(nextAccount),
            lastSnapshotAt: new Date(),
        })
        .where(eq(tradingAccounts.id, account.id));
    if (
        payout.status === "withdrawing" &&
        productPayout(firm, account.productId)?.mode ===
            "freezeUntilApproved" &&
        !staysFrozen(
            firm,
            account.productId,
            await loadOpen(tx, account.id),
            payout.id
        )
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
        "app.payout.status": "rejected",
        "app.payout.reason": "admin",
    });
    return ok({ payout: next, tradingAccount: nextAccount });
}

export function rejectPayout(
    db: Db,
    firm: FirmConfig,
    bridgeOf: BridgeOf,
    payoutId: string
): ResultAsync<PayoutDone, PayoutError> {
    // ponytail: row lock held during bridge HTTP, outbox/NAK if payout volume hurts
    return new ResultAsync(
        db.transaction((tx) => rejectIn(tx, firm, bridgeOf, payoutId))
    );
}
