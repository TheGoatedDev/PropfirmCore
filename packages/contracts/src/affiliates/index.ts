import { z } from "zod";
import { cursorPageSchema } from "#/shared/index.ts";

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
    /** They hold a paid Payment. */
    purchased: z.boolean(),
});

export const referralListSchema = cursorPageSchema(referralSchema);
