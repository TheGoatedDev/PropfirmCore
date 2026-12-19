import { z } from "zod";
import {
    currencyCodeSchema,
    cursorPageSchema,
    minorUnitsSchema,
} from "#/shared/index.ts";
import { tradingAccountWireSchema } from "#/trading-accounts/index.ts";

export const paymentStatuses = [
    "pending",
    "paid",
    "failed",
    "canceled",
    "refunded",
    "disputed",
    "charged_back",
] as const;

export const paymentSchema = z.object({
    id: z.string(),
    userId: z.string(),
    productId: z.string(),
    amount: z.number(),
    currency: z.string(),
    provider: z.string(),
    providerRef: z.string().nullable(),
    status: z.enum(paymentStatuses),
    brokerId: z.string(),
    tradingAccountId: z.string().nullable(),
    createdAt: z.date(),
});

/** A payment on the wire: money in integer minor units. */
export const paymentOutSchema = paymentSchema.extend({
    amount: minorUnitsSchema,
    currency: currencyCodeSchema,
    createdAt: z.iso.datetime(),
});

export const paymentListSchema = cursorPageSchema(paymentOutSchema);

export const buyProductBodySchema = z.object({
    brokerId: z.string().min(1),
});

export const checkoutStartedSchema = z.object({
    payment: paymentOutSchema.nullable(),
    tradingAccount: tradingAccountWireSchema.nullable(),
    redirectUrl: z.string().nullable(),
});

export const paymentCompletedSchema = z.object({
    payment: paymentOutSchema,
    tradingAccount: tradingAccountWireSchema.nullable(),
});

export const paymentWebhookParamSchema = z.object({
    provider: z.string().min(1),
});

export const paymentWebhookReceivedSchema = z.object({
    ok: z.literal(true),
    /** `null` when the event is not one the lifecycle acts on. */
    paymentId: z.string().nullable(),
});

export const paymentRefundedSchema = z.object({
    payment: paymentOutSchema,
    /** The provider confirms by webhook; the payment is still `paid` until then. */
    requested: z.boolean(),
});

export type Payment = z.infer<typeof paymentSchema>;
export type PaymentOut = z.infer<typeof paymentOutSchema>;

/** Providers whose API keys an Admin sets with PUT /checkout/credentials/{provider}. */
export const credentialProviders = ["stripe"] as const;
export type CredentialProvider = (typeof credentialProviders)[number];

/** What an Admin reads back: whether keys are set, never the keys. */
export const checkoutCredentialsViewSchema = z.object({
    provider: z.enum(credentialProviders),
    set: z.boolean(),
    /** `test` or `live`, from the secret key's prefix. */
    mode: z.enum(["test", "live"]).nullable(),
    secretKeyLast4: z.string().nullable(),
});
export type CheckoutCredentialsView = z.infer<
    typeof checkoutCredentialsViewSchema
>;
