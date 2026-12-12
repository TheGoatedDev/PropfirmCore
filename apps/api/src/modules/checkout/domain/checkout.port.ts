import type { ResultAsync } from "neverthrow";

export type CreateCheckout = {
    paymentId: string;
    userId: string;
    productId: string;
    amount: number;
    currency: string;
};

export type CheckoutSession = {
    paymentId: string;
    redirectUrl: string | null;
    providerRef?: string;
};

export type VerifyInput =
    | { kind: "id"; paymentId: string; providerRef?: string }
    | { kind: "webhook"; headers: Headers; body: string };

export type Verified = { paymentId: string; providerRef: string };

/** Proof failed (401), or this provider takes no such input (404). */
export type NotVerified = {
    code: "payment_not_verified" | "not_found";
    detail: string;
};

export type CheckoutAdapter = {
    create: (req: CreateCheckout) => Promise<CheckoutSession>;
    verify: (input: VerifyInput) => ResultAsync<Verified, NotVerified>;
};
