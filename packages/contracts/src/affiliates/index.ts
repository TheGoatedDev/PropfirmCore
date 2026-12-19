import { z } from "zod";
import {
    currencyCodeSchema,
    cursorPageSchema,
    minorUnitsSchema,
} from "#/shared/index.ts";

/** 8 characters of Crockford base32: no I, L, O or U. */
export const referralCodeAlphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export const referralCodeSchema = z
    .string()
    // biome-ignore lint/style/useUnicodeRegex: Zod copies flags into the OpenAPI pattern as "/u"
    .regex(/^[0-9A-HJKMNP-TV-Z]{8}$/);

/** The signed-in User as an Affiliate. */
export const affiliateMeSchema = z.object({
    code: referralCodeSchema,
    /** An Admin disabled this Affiliate: the code no longer attributes. */
    disabled: z.boolean(),
    createdAt: z.iso.datetime(),
});
export type AffiliateMe = z.infer<typeof affiliateMeSchema>;

/** A code a visitor opened, as the public check answers it. */
export const referralCodeViewSchema = z.object({
    code: referralCodeSchema,
    /** How long the trader site keeps the code before sign-up. */
    cookieDays: z.number().int().positive(),
});

/** A User who signed up through your code. No name or email. */
export const referralSchema = z.object({
    joinedAt: z.iso.datetime(),
    /** They paid for a purchase, even if it was refunded later. */
    purchased: z.boolean(),
});

export const referralListSchema = cursorPageSchema(referralSchema);

export const commissionEntryKinds = [
    "commission",
    "clawback",
    "adjustment",
] as const;
export const commissionStatuses = ["accrued", "held", "reversed"] as const;

const money = minorUnitsSchema.describe(
    "Signed integer minor units of `currency`."
);

/** One ledger entry. `status` is set on Commission entries only. */
export const commissionEntrySchema = z.object({
    id: z.string(),
    kind: z.enum(commissionEntryKinds),
    status: z.enum(commissionStatuses).nullable(),
    amount: money,
    currency: currencyCodeSchema,
    rate: z.number().nullable(),
    paymentId: z.string().nullable(),
    note: z.string().nullable(),
    /** The Commission payout that included it, once paid. */
    payoutId: z.string().nullable(),
    createdAt: z.iso.datetime(),
});
export type CommissionEntry = z.infer<typeof commissionEntrySchema>;

export const commissionEntryListSchema = cursorPageSchema(
    commissionEntrySchema
);

/** Totals over an Affiliate's ledger, in minor units. */
export const earningsSchema = z.object({
    currency: currencyCodeSchema,
    /** Unpaid accrued Commission. */
    accrued: money,
    /** Commission waiting on a dispute. */
    held: money,
    /** What a Commission payout would pay now; may be negative. */
    payable: money,
    /** Every Commission payout so far. */
    paid: money,
});
export type Earnings = z.infer<typeof earningsSchema>;

/** One word for a ledger entry: `paid` once paid, else its status or kind. */
export function entryState(e: {
    kind: string;
    status: string | null;
    payoutId: string | null;
}): string {
    if (e.payoutId) {
        return "paid";
    }
    return e.status ?? e.kind;
}

/** An Affiliate as Staff see it. */
export const affiliateAdminSchema = z.object({
    userId: z.string(),
    email: z.string(),
    name: z.string(),
    code: referralCodeSchema,
    disabled: z.boolean(),
    createdAt: z.iso.datetime(),
    /** Users referred so far. */
    referrals: z.number().int().nonnegative(),
    earnings: earningsSchema,
});
export type AffiliateAdmin = z.infer<typeof affiliateAdminSchema>;

export const affiliateAdminListSchema = cursorPageSchema(affiliateAdminSchema);

export const adjustmentBodySchema = z.object({
    amount: minorUnitsSchema
        .refine((n) => n !== 0, "Not zero")
        .describe("Signed integer minor units of the firm currency."),
    note: z.string().trim().min(1, "Say why").max(500),
});

export const commissionPayoutSchema = z.object({
    id: z.string(),
    affiliateId: z.string(),
    amount: minorUnitsSchema,
    currency: currencyCodeSchema,
    createdAt: z.iso.datetime(),
});
