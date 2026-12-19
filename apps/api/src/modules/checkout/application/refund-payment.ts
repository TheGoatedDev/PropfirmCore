import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type { Db } from "@propfirmcore/db";
import {
    payments,
    payouts,
    tradingAccountFromRow,
    tradingAccounts,
} from "@propfirmcore/db";
import { onFundedPhase } from "@propfirmcore/domain";
import { event } from "@propfirmcore/telemetry";
import { eq } from "drizzle-orm";
import { err, errAsync, ok, okAsync, ResultAsync } from "neverthrow";
import type { BridgeOf } from "@/modules/brokers/index.ts";
import type {
    ApplyPaymentError,
    PaymentDone,
} from "@/modules/checkout/application/apply-payment-event.ts";
import { applyPaymentEvent } from "@/modules/checkout/application/apply-payment-event.ts";
import { getAdapter } from "@/modules/checkout/infrastructure/checkout-adapters.ts";

export type RefundError =
    | ApplyPaymentError
    | "refund_not_allowed"
    | "refund_failed"
    | "unknown_provider";

export type RefundDone = PaymentDone & {
    /** The provider confirms later; the payment is still `paid`. */
    requested: boolean;
};

/**
 * Full refund of a paid payment whose account is still in evaluation and has
 * no payouts. A provider that refunds asynchronously confirms by webhook.
 */
export function refundPayment(
    db: Db,
    firm: FirmConfig,
    bridgeOf: BridgeOf,
    paymentId: string
): ResultAsync<RefundDone, RefundError> {
    event.set({ "app.payment.id": paymentId });
    return ResultAsync.fromSafePromise(load(db, firm, paymentId)).andThen(
        (checked) => {
            if (checked.isErr()) {
                return errAsync(checked.error);
            }
            const payment = checked.value;
            const adapter = getAdapter(payment.provider);
            if (!adapter) {
                return errAsync("unknown_provider" as const);
            }
            return adapter
                .refund({
                    paymentId: payment.id,
                    providerRef: payment.providerRef,
                    amount: payment.amount,
                    currency: payment.currency,
                })
                .andThen((started) =>
                    started === "requested"
                        ? okAsync({
                              duplicate: false,
                              payment,
                              tradingAccount: null,
                              requested: true,
                          })
                        : applyPaymentEvent(db, firm, bridgeOf, {
                              paymentId: payment.id,
                              provider: payment.provider,
                              type: "refunded",
                          }).map((done) => ({ ...done, requested: false }))
                );
        }
    );
}

async function load(db: Db, firm: FirmConfig, paymentId: string) {
    const [payment] = await db
        .select()
        .from(payments)
        .where(eq(payments.id, paymentId))
        .limit(1);
    if (!payment) {
        return err("not_found" as const);
    }
    event.set({ "app.payment.status": payment.status });
    if (payment.status !== "paid") {
        return err("refund_not_allowed" as const);
    }
    if (payment.tradingAccountId) {
        const [row] = await db
            .select()
            .from(tradingAccounts)
            .where(eq(tradingAccounts.id, payment.tradingAccountId))
            .limit(1);
        const account = row ? tradingAccountFromRow(row) : null;
        const product = firm.products.find((p) => p.id === payment.productId);
        if (account && product && onFundedPhase(account, product)) {
            return err("refund_not_allowed" as const);
        }
        const paidOut = await db
            .select({ id: payouts.id })
            .from(payouts)
            .where(eq(payouts.tradingAccountId, payment.tradingAccountId))
            .limit(1);
        if (paidOut.length > 0) {
            return err("refund_not_allowed" as const);
        }
    }
    return ok(payment);
}
