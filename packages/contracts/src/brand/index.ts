import { z } from "zod";
import { colorModes, contrastIssues, resolveTheme } from "./theme.ts";

export * from "./theme.ts";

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

export const hexSchema = z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "Use a #rrggbb colour");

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
            "Brand colour. Brand, primary and ring derive from it in both modes.",
        ),
    defaultMode: z
        .enum(colorModes)
        .default("system")
        .describe("Mode before a user picks one. Their own pick wins."),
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
            "CSS custom properties (without --) over the shipped theme, per mode.",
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
