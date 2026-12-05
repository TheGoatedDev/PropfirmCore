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

export type NotVerified = { code: "payment_not_verified"; detail: string };

export type CheckoutAdapter = {
    create: (req: CreateCheckout) => Promise<CheckoutSession>;
    verify: (input: VerifyInput) => ResultAsync<Verified, NotVerified>;
};
