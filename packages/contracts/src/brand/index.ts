import { z } from "zod";

/** https, or a same-origin path. Never `data:`, `http:` or `javascript:`. */
export function isAssetUrl(value: string): boolean {
    if (value.includes("\\")) return false;
    if (value.startsWith("/")) return !value.startsWith("//");
    try {
        return new URL(value).protocol === "https:";
    } catch {
        return false;
    }
}

export const assetUrlSchema = z
    .string()
    .max(2048)
    .refine(isAssetUrl, "Use an https:// URL or a path starting with /");

export const brandSchema = z.object({
    logoUrl: assetUrlSchema.optional().describe("Logo on light surfaces."),
    logoDarkUrl: assetUrlSchema
        .optional()
        .describe("Logo in dark mode. Falls back to logoUrl."),
    faviconUrl: assetUrlSchema.optional(),
    supportEmail: z.email().optional(),
});

/** What GET /firm/brand returns: public, so the sign-in page can show it. */
export const brandViewSchema = z.object({
    name: z.string(),
    logoUrl: z.string().nullable(),
    logoDarkUrl: z.string().nullable(),
    faviconUrl: z.string().nullable(),
    supportEmail: z.string().nullable(),
});

export type Brand = z.infer<typeof brandSchema>;
export type BrandView = z.infer<typeof brandViewSchema>;

export function brandView(name: string, brand: Brand): BrandView {
    return {
        name,
        logoUrl: brand.logoUrl ?? null,
        logoDarkUrl: brand.logoDarkUrl ?? null,
        faviconUrl: brand.faviconUrl ?? null,
        supportEmail: brand.supportEmail ?? null,
    };
}
