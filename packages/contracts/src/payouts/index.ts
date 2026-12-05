import { z } from "zod";
import {
    currencyCodeSchema,
    cursorPageSchema,
    minorUnitsSchema,
} from "#/shared/index.ts";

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
    createdAt: z.date(),
});

/** A payout on the wire: money in integer minor units. */
export const payoutOutSchema = payoutSchema.extend({
    amount: minorUnitsSchema.positive(),
    currency: currencyCodeSchema,
    createdAt: z.iso.datetime(),
});

export const payoutListSchema = cursorPageSchema(payoutOutSchema);

export const requestPayoutBodySchema = z.object({
    amount: minorUnitsSchema
        .positive()
        .describe("Integer minor units of the firm currency, such as cents."),
});

/**
 * The payout form: the same body, but the trader types major units (12.34).
 * Convert with `toMinor` before sending.
 */
export const requestPayoutFormSchema = requestPayoutBodySchema.extend({
    amount: z.coerce.number().positive("Enter an amount above zero"),
});

export type PayoutStatus = z.infer<typeof payoutStatusSchema>;
export type PayoutReason = z.infer<typeof payoutReasonSchema>;
export type Payout = z.infer<typeof payoutSchema>;
export type PayoutOut = z.infer<typeof payoutOutSchema>;
