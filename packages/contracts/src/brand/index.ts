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

/** A lowercase host name without port, such as `beta.example.com`. */
export const hostSchema = z
    .string()
    .max(253)
    .regex(
        // biome-ignore lint/style/useUnicodeRegex: Zod copies flags into the OpenAPI pattern as "/u"
        /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/,
        "Use a lowercase host name without port"
    );

export const brandIdSchema = z
    .string()
    .max(40)
    // biome-ignore lint/style/useUnicodeRegex: Zod copies flags into the OpenAPI pattern as "/u"
    .regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/);

/** One face the Firm sells under. The first in `FirmConfig.brands` is the default. */
export const firmBrandSchema = brandSchema.extend({
    id: brandIdSchema.describe("Fixed once made. Products point at it."),
    name: z.string().trim().min(1, "Name is required").max(80),
    hosts: z
        .array(hostSchema)
        .max(20)
        .default([])
        .describe(
            "Hosts that show this Brand. An unknown host shows the default Brand."
        ),
    listed: z
        .boolean()
        .default(false)
        .describe("Shown in the footer of the Firm's other Brands."),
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
    firmName: z
        .string()
        .nullable()
        .describe("The Firm behind the Brand. Null when the names match."),
    siblings: z
        .array(z.object({ name: z.string(), url: z.string() }))
        .describe("The Firm's other listed Brands."),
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
export type FirmBrand = z.infer<typeof firmBrandSchema>;
export type FirmBrandInput = z.input<typeof firmBrandSchema>;

const portOrDot = /(?::\d+|\.)$/u;

/** Lowercase, without port or trailing dot. Null for a missing host. */
export function normalizeHost(host: string | null | undefined): string | null {
    const h = host?.trim().toLowerCase().replace(portOrDot, "");
    return h || null;
}

/** Picks the Brand for a host: the one that lists it, else the default (first). */
export function brandForHost<B extends { hosts: string[] }>(
    brands: B[],
    host: string | null | undefined
): B {
    const h = normalizeHost(host);
    const pick = (h && brands.find((b) => b.hosts.includes(h))) || brands[0];
    if (!pick) {
        throw new Error("a Firm has at least one Brand");
    }
    return pick;
}

/** The public view of one Brand, with the Firm's other listed Brands. */
export function brandView(
    firmName: string,
    brand: FirmBrand,
    all: FirmBrand[] = [brand]
): BrandView {
    return {
        name: brand.name,
        firmName: firmName === brand.name ? null : firmName,
        siblings: all
            .filter((b) => b.id !== brand.id && b.listed && b.hosts[0])
            .map((b) => ({ name: b.name, url: `https://${b.hosts[0]}` })),
        logoUrl: brand.logoUrl ?? null,
        logoDarkUrl: brand.logoDarkUrl ?? null,
        faviconUrl: brand.faviconUrl ?? null,
        supportEmail: brand.supportEmail ?? null,
        defaultMode: brand.defaultMode,
        theme: resolveTheme(brand),
    };
}
