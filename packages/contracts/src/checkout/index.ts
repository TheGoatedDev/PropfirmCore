import { z } from "zod";
import { cursorPageSchema } from "../shared/index.ts";
import { tradingAccountSchema } from "../trading-accounts/index.ts";

export const paymentStatuses = [
    "pending",
    "paid",
    "failed",
    "canceled",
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
});

export const paymentListSchema = cursorPageSchema(paymentSchema);

export const buyProductBodySchema = z.object({
    brokerId: z.string().min(1),
});

export const checkoutStartedSchema = z.object({
    payment: paymentSchema.nullable(),
    tradingAccount: tradingAccountSchema.nullable(),
    redirectUrl: z.string().nullable(),
});

export const paymentCompletedSchema = z.object({
    payment: paymentSchema,
    tradingAccount: tradingAccountSchema.nullable(),
});

export type Payment = z.infer<typeof paymentSchema>;
