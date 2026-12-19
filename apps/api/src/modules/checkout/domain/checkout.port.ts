import type { ResultAsync } from "neverthrow";
import type { PaymentEventType } from "./payment-lifecycle.ts";

export interface CreateCheckout {
    amount: number;
    currency: string;
    paymentId: string;
    productId: string;
    /** Shown on the provider's payment page. */
    productName: string;
    /** A Brand host to send the trader back to; null uses the trader URL. */
    returnHost?: string | null;
    userId: string;
}

export interface CheckoutSession {
    paymentId: string;
    providerRef?: string;
    redirectUrl: string | null;
}

/** Ask the provider whether it holds the money for a payment (admin Complete). */
export interface VerifyInput {
    paymentId: string;
    providerRef: string | null;
}

export interface Verified {
    paymentId: string;
}

/** Proof failed (401), or this provider takes no such input (404). */
export interface NotVerified {
    code: "payment_not_verified" | "not_found";
    detail: string;
}

/** A signed provider event, mapped onto the payment lifecycle. */
export interface ProviderEvent {
    eventId: string;
    paymentId: string;
    type: PaymentEventType;
}

export interface RefundInput {
    amount: number;
    currency: string;
    paymentId: string;
    providerRef: string | null;
}

/**
 * `done`: the money is back, apply `refunded` now. `requested`: the provider
 * confirms later with a `refunded` event.
 */
export type RefundStarted = "done" | "requested";

export interface CheckoutAdapter {
    create: (req: CreateCheckout) => Promise<CheckoutSession>;
    /** Signed webhook to a lifecycle event; `null` for events we ignore. */
    parseWebhook: (
        headers: Headers,
        body: string
    ) => ResultAsync<ProviderEvent | null, NotVerified>;
    refund: (req: RefundInput) => ResultAsync<RefundStarted, "refund_failed">;
    verify: (input: VerifyInput) => ResultAsync<Verified, NotVerified>;
}
