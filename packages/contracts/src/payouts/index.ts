import { z } from "zod";
import {
    currencyCodeSchema,
    cursorPageSchema,
    minorUnitsSchema,
} from "#/shared/index.ts";

export const payoutStatuses = [
    "pending",
    // Approved, money move sent to the broker but not yet committed.
    "withdrawing",
    "approved",
    "sending",
    "rejected",
    "paid",
] as const;

/** Cash rails. A destination kind with no rail is paid by hand. */
export const payoutRails = ["webhook", "wise", "usdc"] as const;
export const payoutRailSchema = z.enum(payoutRails);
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
    rail: payoutRailSchema
        .nullable()
        .describe("Set on pay; null when paid by hand."),
    providerRef: z
        .string()
        .nullable()
        .describe(
            "The rail's id for the transfer, such as a Wise transfer id or a tx hash."
        ),
    attempt: z
        .number()
        .int()
        .min(0)
        .describe("Sends tried. Each retry after a failure is a new attempt."),
    sendingSince: z.date().nullable(),
    needsAttention: z
        .boolean()
        .describe(
            "Sending for 72 hours with no answer from the rail. Check the rail by hand."
        ),
});

/** A payout on the wire: money in integer minor units. */
export const payoutOutSchema = payoutSchema.extend({
    amount: minorUnitsSchema.positive(),
    currency: currencyCodeSchema,
    createdAt: z.iso.datetime(),
    sendingSince: z.iso.datetime().nullable(),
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

export type PayoutRail = z.infer<typeof payoutRailSchema>;
export type PayoutStatus = z.infer<typeof payoutStatusSchema>;
export type PayoutReason = z.infer<typeof payoutReasonSchema>;
export type Payout = z.infer<typeof payoutSchema>;
export type PayoutOut = z.infer<typeof payoutOutSchema>;
export * from "./destinations.ts";
