import { z } from "zod";
import { cursorPageSchema } from "../shared/index.ts";

export const payoutStatuses = [
    "pending",
    "approved",
    "rejected",
    "paid",
] as const;
export const payoutReasons = ["uncoverable", "admin"] as const;

export const payoutStatusSchema = z.enum(payoutStatuses);
export const payoutReasonSchema = z.enum(payoutReasons);

export const payoutSchema = z.object({
    id: z.string().min(1),
    userId: z.string().min(1),
    tradingAccountId: z.string().min(1),
    amount: z.number().positive(),
    currency: z.string().min(1),
    status: payoutStatusSchema,
    reason: payoutReasonSchema.nullable(),
});

export const payoutListSchema = cursorPageSchema(payoutSchema);

export const requestPayoutBodySchema = z.object({
    amount: z.number().positive(),
});

export type PayoutStatus = z.infer<typeof payoutStatusSchema>;
export type PayoutReason = z.infer<typeof payoutReasonSchema>;
export type Payout = z.infer<typeof payoutSchema>;
