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

/** Where a payout goes, masked. Fixed when the payout was requested. */
export const payoutDestinationViewSchema = z.object({
    kind: z.enum(["bank", "crypto"]),
    label: z.string(),
    holderName: z.string(),
});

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
    destination: payoutDestinationViewSchema.nullable(),
    traderName: z
        .string()
        .describe(
            "The trader's account name, to compare with the holder name."
        ),
});

export const payoutListSchema = cursorPageSchema(payoutOutSchema);

export const requestPayoutBodySchema = z.object({
    amount: minorUnitsSchema
        .positive()
        .describe("Integer minor units of the firm currency, such as cents."),
    destinationId: z
        .string()
        .min(1)
        .optional()
        .describe(
            "A usable payout destination of yours. Without one, the firm pays by hand."
        ),
});

export type PayoutStatus = z.infer<typeof payoutStatusSchema>;
export type PayoutReason = z.infer<typeof payoutReasonSchema>;
export type Payout = z.infer<typeof payoutSchema>;
export type PayoutOut = z.infer<typeof payoutOutSchema>;
export * from "./destinations.ts";
