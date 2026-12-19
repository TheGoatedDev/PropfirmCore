import { z } from "zod";
import type { BrandToken } from "./theme.ts";
import {
    brandTokens,
    colorModes,
    contrastIssues,
    resolveTheme,
} from "./theme.ts";

export * from "./color.ts";
export * from "./theme.ts";

/** https, or a same-origin path. Never `data:`, `http:` or `javascript:`. */
export function isAssetUrl(value: string): boolean {
    if (value.includes("\\")) {
        return false;
    }
    if (value.startsWith("/")) {
        return !value.startsWith("//");
    }
    try {
        return new URL(value).protocol === "https:";
    } catch {
        return false;
    }
}

export const hexSchema = z
    .string()
    // biome-ignore lint/style/useUnicodeRegex: Zod copies flags into the OpenAPI pattern as "/u"
    .regex(/^#[0-9a-fA-F]{6}$/, "Use a #rrggbb colour");

/** Overrides for one mode. Unknown token names are refused. */
export const tokenMapSchema = z.strictObject(
    Object.fromEntries(brandTokens.map((t) => [t, hexSchema.optional()])) as {
        [K in BrandToken]: z.ZodOptional<typeof hexSchema>;
    }
);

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
    color: hexSchema
        .optional()
        .describe(
            "Brand colour. Brand, primary and ring derive from it in both modes."
        ),
    defaultMode: z
        .enum(colorModes)
        .default("system")
        .describe("Mode before a user picks one. Their own pick wins."),
    tokens: z
        .object({
            light: tokenMapSchema.optional(),
            dark: tokenMapSchema.optional(),
        })
        .optional()
        .describe(
            "Per-mode overrides, applied after the colour. Status colours are not here."
        ),
    radius: z
        .number()
        .min(0)
        .max(2)
        .optional()
        .describe("Corner radius in rem. Default 0.625."),
});

/** Every text pair meets WCAG AA once the theme resolves. */
export function refineBrand(val: Brand, ctx: z.RefinementCtx) {
    for (const issue of contrastIssues(val)) {
        ctx.addIssue({ code: "custom", ...issue });
    }
}

/** What GET /firm/brand returns: public, so the sign-in page can show it. */
export const brandViewSchema = z.object({
    name: z.string(),
    logoUrl: z.string().nullable(),
    logoDarkUrl: z.string().nullable(),
    faviconUrl: z.string().nullable(),
    supportEmail: z.string().nullable(),
    defaultMode: z.enum(colorModes),
    theme: z
        .object({
            light: z.record(z.string(), z.string()),
            dark: z.record(z.string(), z.string()),
            radius: z.string().nullable(),
        })
        .describe(
            "CSS custom properties (without --) over the shipped theme, per mode."
        ),
});

export type Brand = z.infer<typeof brandSchema>;
/** As stored: defaults not yet applied. */
export type BrandInput = z.input<typeof brandSchema>;
export type BrandView = z.infer<typeof brandViewSchema>;

export function brandView(name: string, brand: Brand): BrandView {
    return {
        name,
        logoUrl: brand.logoUrl ?? null,
        logoDarkUrl: brand.logoDarkUrl ?? null,
        faviconUrl: brand.faviconUrl ?? null,
        supportEmail: brand.supportEmail ?? null,
        defaultMode: brand.defaultMode,
        theme: resolveTheme(brand),
    };
}
