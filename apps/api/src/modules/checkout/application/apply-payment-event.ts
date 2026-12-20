import { createId } from "@paralleldrive/cuid2";
import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type { TradingAccount } from "@propfirmcore/contracts/trading-accounts";
import type { Db, Tx } from "@propfirmcore/db";
import {
    paymentEvents,
    payments,
    tradingAccountFromRow,
    tradingAccounts,
    tradingAccountToRow,
} from "@propfirmcore/db";
import { forceFail, openTradingAccount } from "@propfirmcore/domain";
import { businessSpan, event } from "@propfirmcore/telemetry";
import { and, eq } from "drizzle-orm";
import type { Result } from "neverthrow";
import { err, ok, ResultAsync } from "neverthrow";
import { applyCommission } from "@/modules/affiliates/index.ts";
import type { BridgeOf } from "@/modules/brokers/index.ts";
import type { PaymentEventType } from "@/modules/checkout/domain/payment-lifecycle.ts";
import {
    failsAccount,
    paymentTransition,
} from "@/modules/checkout/domain/payment-lifecycle.ts";
import { kycBlocksInstantFunded, kycVerifiedOf } from "@/modules/kyc/index.ts";

export type ApplyPaymentError =
    | "not_found"
    | "not_pending"
    | "unknown_product"
    | "kyc_required"
    | "unknown_bridge"
    | "bridge_failed";

export interface PaymentDone {
    /** The event id was already applied; nothing changed. */
    duplicate: boolean;
    payment: typeof payments.$inferSelect;
    tradingAccount: TradingAccount | null;
}

export interface PaymentEventInput {
    /** Provider event id; absent for admin actions and free products. */
    eventId?: string;
    paymentId: string;
    provider: string;
    /** Admin Complete: a payment that is not pending is a 409, not a no-op. */
    strict?: boolean;
    type: PaymentEventType;
}

/**
 * Move a payment along its lifecycle (packages/specs/checkout.qnt) under a
 * row lock. Opens the trading account on `paid`, fails it on `refunded` or
 * `charged_back`. An event that does not apply, or was seen, changes nothing.
 */
export function applyPaymentEvent(
    db: Db,
    firm: FirmConfig,
    bridgeOf: BridgeOf,
    input: PaymentEventInput
): ResultAsync<PaymentDone, ApplyPaymentError> {
    event.set({
        "app.payment.id": input.paymentId,
        "app.payment.event_type": input.type,
        "app.payment.event_id": input.eventId,
    });
    return new ResultAsync(
        businessSpan("payment event", () =>
            db.transaction((tx) => apply(tx, firm, bridgeOf, input))
        )
    );
}

async function accountOf(tx: Tx, id: string | null) {
    if (!id) {
        return null;
    }
    const rows = await tx
        .select()
        .from(tradingAccounts)
        .where(eq(tradingAccounts.id, id))
        .limit(1);
    return rows[0] ? tradingAccountFromRow(rows[0]) : null;
}

async function apply(
    tx: Tx,
    firm: FirmConfig,
    bridgeOf: BridgeOf,
    input: PaymentEventInput
): Promise<Result<PaymentDone, ApplyPaymentError>> {
    const [payment] = await tx
        .select()
        .from(payments)
        .where(eq(payments.id, input.paymentId))
        .for("update")
        .limit(1);
    if (!payment || payment.provider !== input.provider) {
        return err("not_found" as const);
    }
    event.set({
        "app.payment.status_from": payment.status,
        "app.payment.status": payment.status,
        "app.product.id": payment.productId,
        "app.broker.id": payment.brokerId,
    });
    const unchanged = async (duplicate: boolean) =>
        ok({
            duplicate,
            payment,
            tradingAccount: await accountOf(tx, payment.tradingAccountId),
        });
    const { eventId } = input;
    if (eventId) {
        const seen = await tx
            .select({ id: paymentEvents.eventId })
            .from(paymentEvents)
            .where(
                and(
                    eq(paymentEvents.provider, input.provider),
                    eq(paymentEvents.eventId, eventId)
                )
            )
            .limit(1);
        event.set({ "app.payment.event_duplicate": seen.length > 0 });
        if (seen.length > 0) {
            return unchanged(true);
        }
    }
    // Recorded even when it changes nothing, so a retry stays a no-op later.
    // Not before a failed provision: the provider must be able to retry that.
    const record = () =>
        eventId
            ? tx.insert(paymentEvents).values({
                  provider: input.provider,
                  eventId,
                  type: input.type,
                  paymentId: payment.id,
              })
            : Promise.resolve();
    const target = paymentTransition(payment.status, input.type);
    if (!target) {
        // Complete on a paid payment replays its result (idempotent retries).
        const replay = input.type === "paid" && payment.status === "paid";
        if (input.strict && !replay) {
            return err("not_pending" as const);
        }
        await record();
        return unchanged(false);
    }
    let tradingAccount: TradingAccount | null = null;
    if (payment.status === "pending" && target === "paid") {
        const opened = await provision(tx, firm, bridgeOf, payment);
        if (opened.isErr()) {
            return err(opened.error);
        }
        tradingAccount = opened.value;
        await tx
            .insert(tradingAccounts)
            .values(tradingAccountToRow(opened.value));
    } else {
        tradingAccount = await accountOf(tx, payment.tradingAccountId);
        if (
            failsAccount(target) &&
            tradingAccount &&
            tradingAccount.status !== "failed"
        ) {
            tradingAccount = forceFail(tradingAccount);
            await tx
                .update(tradingAccounts)
                .set(tradingAccountToRow(tradingAccount))
                .where(eq(tradingAccounts.id, tradingAccount.id));
        }
    }
    const tradingAccountId = tradingAccount?.id ?? payment.tradingAccountId;
    await tx
        .update(payments)
        .set({ status: target, tradingAccountId })
        .where(eq(payments.id, payment.id));
    await applyCommission(tx, firm, payment, payment.status, target);
    await record();
    event.set({
        "app.payment.status": target,
        "app.trading_account.id": tradingAccount?.id,
        "app.trading_account.status": tradingAccount?.status,
    });
    return ok({
        duplicate: false,
        payment: { ...payment, status: target, tradingAccountId },
        tradingAccount,
    });
}

async function provision(
    tx: Tx,
    firm: FirmConfig,
    bridgeOf: BridgeOf,
    payment: typeof payments.$inferSelect
): Promise<Result<TradingAccount, ApplyPaymentError>> {
    const product = firm.products.find((p) => p.id === payment.productId);
    if (!product) {
        return err("unknown_product" as const);
    }
    if (
        kycBlocksInstantFunded(
            firm,
            await kycVerifiedOf(tx, payment.userId),
            product
        )
    ) {
        return err("kyc_required" as const);
    }
    const bridge = bridgeOf(payment.brokerId);
    if (!bridge) {
        return err("unknown_bridge" as const);
    }
    const account = openTradingAccount(
        createId(),
        product,
        firm.dailyClose,
        new Date().toISOString(),
        payment.userId,
        payment.brokerId
    );
    try {
        // Inside the payment lock: a concurrent event waits, then sees `paid`.
        const creds = await bridge.provision(account, account.startBalance);
        return ok({
            ...account,
            brokerLogin: creds.login,
            brokerPassword: creds.password,
        });
    } catch (cause) {
        event.exception(cause);
        event.set({ "app.bridge.failed_call": "provision" });
        return err("bridge_failed" as const);
    }
}
