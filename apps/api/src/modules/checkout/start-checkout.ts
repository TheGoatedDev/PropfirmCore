import { createId } from "@paralleldrive/cuid2";
import type { FirmConfig } from "@propfirmcore/contracts/firm";
import { type Db, payments } from "@propfirmcore/db";
import { eq } from "drizzle-orm";
import { kycBlocksInstantFunded, kycVerifiedOf } from "@/modules/kyc/index.ts";
import { getAdapter } from "./checkout-adapters.ts";
import { completePayment } from "./complete-payment.ts";

export function productFee(firm: FirmConfig, productId: string): number | null {
    const product = firm.products.find((p) => p.id === productId);
    if (!product) return null;
    return product.phases[0]?.fee ?? 0;
}

export async function startCheckout(
    db: Db,
    firm: FirmConfig,
    input: { userId: string; productId: string; brokerId: string },
) {
    const fee = productFee(firm, input.productId);
    if (fee === null) return { ok: false as const, error: "unknown product" };
    const product = firm.products.find((p) => p.id === input.productId);
    if (!product?.brokers.includes(input.brokerId)) {
        return { ok: false as const, error: "unknown broker" };
    }
    if (
        kycBlocksInstantFunded(
            firm,
            await kycVerifiedOf(db, input.userId),
            product,
        )
    ) {
        return { ok: false as const, error: "kyc required" };
    }
    const provider = firm.checkout.provider;
    const adapter = getAdapter(provider);
    if (!adapter) return { ok: false as const, error: "unknown provider" };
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
        const done = await completePayment(db, firm, paymentId);
        if (!done.ok) return done;
        return { ...done, redirectUrl: null };
    }
    const session = await adapter.create({
        paymentId,
        userId: input.userId,
        productId: input.productId,
        amount: fee,
        currency: firm.checkout.currency,
    });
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
    return {
        ok: true as const,
        payment: rows[0],
        tradingAccount: null,
        redirectUrl: session.redirectUrl,
    };
}
