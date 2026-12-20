import { createId } from "@paralleldrive/cuid2";
import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type { Db } from "@propfirmcore/db";
import { payments } from "@propfirmcore/db";
import { eq } from "drizzle-orm";
import type { ResultAsync } from "neverthrow";
import { err, ok, safeTry } from "neverthrow";
import type { BridgeOf } from "@/modules/brokers/index.ts";
import type {
    ApplyPaymentError,
    PaymentDone,
} from "@/modules/checkout/application/apply-payment-event.ts";
import { applyPaymentEvent } from "@/modules/checkout/application/apply-payment-event.ts";
import { getAdapter } from "@/modules/checkout/infrastructure/checkout-adapters.ts";
import { kycBlocksInstantFunded, kycVerifiedOf } from "@/modules/kyc/index.ts";
import { log } from "@/shared/logger.ts";

export function productFee(firm: FirmConfig, productId: string): number | null {
    const product = firm.products.find((p) => p.id === productId);
    if (!product) {
        return null;
    }
    return product.phases[0]?.fee ?? 0;
}

export type StartCheckoutError =
    | ApplyPaymentError
    | "unknown_broker"
    | "unknown_provider"
    | "checkout_unavailable";

export function startCheckout(
    db: Db,
    firm: FirmConfig,
    bridgeOf: BridgeOf,
    input: {
        userId: string;
        productId: string;
        brokerId: string;
        /** The Brand the buyer is on; another Brand's Product is unknown here. */
        brandId: string;
        /** The Brand host the buyer returns to after paying; null for the default. */
        returnHost: string | null;
    }
): ResultAsync<
    PaymentDone & { redirectUrl: string | null },
    StartCheckoutError
> {
    return safeTry(async function* () {
        const product = firm.products.find(
            (p) => p.id === input.productId && p.brandId === input.brandId
        );
        const fee = product ? productFee(firm, product.id) : null;
        if (fee === null) {
            return err("unknown_product" as const);
        }
        if (!product?.brokers.includes(input.brokerId)) {
            return err("unknown_broker" as const);
        }
        if (
            kycBlocksInstantFunded(
                firm,
                await kycVerifiedOf(db, input.userId),
                product
            )
        ) {
            return err("kyc_required" as const);
        }
        const { provider } = firm.checkout;
        const adapter = getAdapter(provider);
        if (!adapter) {
            return err("unknown_provider" as const);
        }
        const paymentId = createId();
        await db.insert(payments).values({
            id: paymentId,
            userId: input.userId,
            productId: input.productId,
            amount: fee,
            currency: firm.checkout.currency,
            provider,
            status: "pending",
            brokerId: input.brokerId,
        });
        if (fee === 0) {
            const done = yield* applyPaymentEvent(db, firm, bridgeOf, {
                paymentId,
                provider,
                type: "paid",
                strict: true,
            });
            return ok({ ...done, redirectUrl: null });
        }
        let session: Awaited<ReturnType<typeof adapter.create>>;
        try {
            session = await adapter.create({
                paymentId,
                userId: input.userId,
                productId: input.productId,
                productName: product.name,
                amount: fee,
                currency: firm.checkout.currency,
                returnHost: input.returnHost,
            });
        } catch (cause) {
            // No session: the payment can never be paid, so it fails now.
            log.warn({ paymentId, err: cause }, "checkout session failed");
            await db
                .update(payments)
                .set({ status: "failed" })
                .where(eq(payments.id, paymentId));
            return err("checkout_unavailable" as const);
        }
        if (session.providerRef) {
            await db
                .update(payments)
                .set({ providerRef: session.providerRef })
                .where(eq(payments.id, paymentId));
        }
        const rows = await db
            .select()
            .from(payments)
            .where(eq(payments.id, paymentId))
            .limit(1);
        return ok({
            duplicate: false,
            payment: rows[0],
            tradingAccount: null,
            redirectUrl: session.redirectUrl,
        });
    });
}
