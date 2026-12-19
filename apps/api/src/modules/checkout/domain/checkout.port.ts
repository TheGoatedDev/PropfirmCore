import type { ResultAsync } from "neverthrow";

export interface CreateCheckout {
    amount: number;
    currency: string;
    paymentId: string;
    productId: string;
    userId: string;
}

export interface CheckoutSession {
    paymentId: string;
    providerRef?: string;
    redirectUrl: string | null;
}

export type VerifyInput =
    | { kind: "id"; paymentId: string; providerRef?: string }
    | { kind: "webhook"; headers: Headers; body: string };

export interface Verified {
    paymentId: string;
    providerRef: string;
}

/** Proof failed (401), or this provider takes no such input (404). */
export interface NotVerified {
    code: "payment_not_verified" | "not_found";
    detail: string;
}

export interface CheckoutAdapter {
    create: (req: CreateCheckout) => Promise<CheckoutSession>;
    verify: (input: VerifyInput) => ResultAsync<Verified, NotVerified>;
}
