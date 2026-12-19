import { z } from "zod";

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
