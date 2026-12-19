import { createId } from "@paralleldrive/cuid2";
import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type { TradingAccount } from "@propfirmcore/contracts/trading-accounts";
import type { Db } from "@propfirmcore/db";
import {
    payments,
    tradingAccountFromRow,
    tradingAccounts,
    tradingAccountToRow,
} from "@propfirmcore/db";
import { openTradingAccount } from "@propfirmcore/domain";
import { businessSpan, event } from "@propfirmcore/telemetry";
import { eq } from "drizzle-orm";
import type { Result } from "neverthrow";
import { err, ok, ResultAsync } from "neverthrow";
import type { BridgeOf } from "@/modules/brokers/index.ts";
import { kycBlocksInstantFunded, kycVerifiedOf } from "@/modules/kyc/index.ts";

export type CompletePaymentError =
    | "not_found"
    | "not_pending"
    | "unknown_product"
    | "kyc_required"
    | "unknown_bridge"
    | "bridge_failed";

export interface PaymentDone {
    payment: typeof payments.$inferSelect;
    tradingAccount: TradingAccount | null;
}

export function completePayment(
    db: Db,
    firm: FirmConfig,
    bridgeOf: BridgeOf,
    paymentId: string
): ResultAsync<PaymentDone, CompletePaymentError> {
    event.set({ "app.payment.id": paymentId });
    return new ResultAsync(
        businessSpan("checkout complete", () =>
            complete(db, firm, bridgeOf, paymentId)
        )
    );
}

async function complete(
    db: Db,
    firm: FirmConfig,
    bridgeOf: BridgeOf,
    paymentId: string
): Promise<Result<PaymentDone, CompletePaymentError>> {
    const rows = await db
        .select()
        .from(payments)
        .where(eq(payments.id, paymentId))
        .limit(1);
    const payment = rows[0];
    if (!payment) {
        return err("not_found" as const);
    }
    event.set({
        "app.payment.status": payment.status,
        "app.product.id": payment.productId,
        "app.broker.id": payment.brokerId,
    });
    if (payment.status === "paid" && payment.tradingAccountId) {
        const acc = await db
            .select()
            .from(tradingAccounts)
            .where(eq(tradingAccounts.id, payment.tradingAccountId))
            .limit(1);
        return ok({
            payment,
            tradingAccount: acc[0] ? tradingAccountFromRow(acc[0]) : null,
        });
    }
    if (payment.status !== "pending") {
        return err("not_pending" as const);
    }
    const product = firm.products.find((p) => p.id === payment.productId);
    if (!product) {
        return err("unknown_product" as const);
    }
    if (
        kycBlocksInstantFunded(
            firm,
            await kycVerifiedOf(db, payment.userId),
            product
        )
    ) {
        return err("kyc_required" as const);
    }
    const now = new Date().toISOString();
    const bridge = bridgeOf(payment.brokerId);
    if (!bridge) {
        return err("unknown_bridge" as const);
    }
    const account = openTradingAccount(
        createId(),
        product,
        firm.dailyClose,
        now,
        payment.userId,
        payment.brokerId
    );
    let creds: { login: string; password: string };
    try {
        creds = await bridge.provision(account, account.startBalance);
    } catch (cause) {
        event.exception(cause);
        event.set({ "app.bridge.failed_call": "provision" });
        return err("bridge_failed" as const);
    }
    const opened = {
        ...account,
        brokerLogin: creds.login,
        brokerPassword: creds.password,
    };
    await db.transaction(async (tx) => {
        await tx.insert(tradingAccounts).values(tradingAccountToRow(opened));
        await tx
            .update(payments)
            .set({ status: "paid", tradingAccountId: opened.id })
            .where(eq(payments.id, paymentId));
    });
    event.set({
        "app.payment.status": "paid",
        "app.trading_account.id": opened.id,
    });
    return ok({
        payment: {
            ...payment,
            status: "paid" as const,
            tradingAccountId: opened.id,
        },
        tradingAccount: opened,
    });
}
