import { createId } from "@paralleldrive/cuid2";
import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type { Payout } from "@propfirmcore/contracts/payouts";
import type { Db, Tx } from "@propfirmcore/db";
import { payments, payoutDestinationCopies, payouts } from "@propfirmcore/db";
import { onFundedPhase } from "@propfirmcore/domain";
import { event } from "@propfirmcore/telemetry";
import { and, eq } from "drizzle-orm";
import type { Result } from "neverthrow";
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
import { getOwnDestination } from "@/modules/payouts/infrastructure/destinations.repo.ts";
import {
    loadAccount,
    loadOpen,
} from "@/modules/payouts/infrastructure/payouts.repo.ts";

export interface RequestPayoutInput {
    amount: number;
    destinationId?: string;
    tradingAccountId: string;
    userId: string;
}

/** Request inside the transaction that holds the account row lock. */
async function requestIn(
    tx: Tx,
    firm: FirmConfig,
    bridgeOf: BridgeOf,
    input: RequestPayoutInput
): Promise<Result<PayoutDone, PayoutError>> {
    const account = await loadAccount(tx, input.tradingAccountId, true);
    if (!account) {
        return err("not_found" as const);
    }
    if (account.userId !== input.userId) {
        return err("forbidden" as const);
    }
    const disputed = await tx
        .select({ id: payments.id })
        .from(payments)
        .where(
            and(
                eq(payments.tradingAccountId, account.id),
                eq(payments.status, "disputed")
            )
        )
        .limit(1);
    if (disputed.length > 0) {
        return err("payment_disputed" as const);
    }
    if (kycBlocksCash(firm, await kycVerifiedOf(tx, input.userId))) {
        return err("kyc_required" as const);
    }
    const product = firm.products.find((p) => p.id === account.productId);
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
    const destination = input.destinationId
        ? await getOwnDestination(tx, input.userId, input.destinationId)
        : undefined;
    if (input.destinationId) {
        event.set({ "app.payout_destination.id": input.destinationId });
        const now = new Date();
        if (
            !(
                destination?.confirmedAt &&
                destination.usableAt &&
                destination.usableAt <= now
            )
        ) {
            return err("destination_not_usable" as const);
        }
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
        rail: null,
        providerRef: null,
        attempt: 0,
        sendingSince: null,
        needsAttention: false,
    };
    await tx.insert(payouts).values(payout);
    if (destination) {
        await tx.insert(payoutDestinationCopies).values({
            payoutId: payout.id,
            destinationId: destination.id,
            kind: destination.kind,
            format: destination.format,
            holderName: destination.holderName,
            label: destination.label,
            details: destination.details,
            providerRef: destination.providerRef,
        });
        event.set({ "app.payout_destination.kind": destination.kind });
    }
    event.set({
        "app.payout.id": payout.id,
        "app.trading_account.id": payout.tradingAccountId,
        "app.payout.status": payout.status,
    });
    return ok({ payout, tradingAccount: account });
}

export function requestPayout(
    db: Db,
    firm: FirmConfig,
    bridgeOf: BridgeOf,
    input: RequestPayoutInput
): ResultAsync<PayoutDone, PayoutError> {
    return new ResultAsync(
        db.transaction((tx) => requestIn(tx, firm, bridgeOf, input))
    );
}
