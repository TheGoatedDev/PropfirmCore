import type {
    Brand,
    BrandToken,
    ColorMode,
    ThemeMode,
} from "@propfirmcore/contracts/brand";
import {
    assetUrlSchema,
    brandTokens,
    colorModes,
    defaultTokens,
    hexSchema,
    hostSchema,
    parseColor,
    refineBrand,
    resolveTheme,
    themeModes,
    toHex,
} from "@propfirmcore/contracts/brand";
import { z } from "zod";

/** The branding form: every field a string, blank meaning "unset". */
export interface BrandForm {
    color: string;
    defaultMode: ColorMode;
    faviconUrl: string;
    /** Comma or space separated. */
    hosts: string;
    listed: boolean;
    logoDarkUrl: string;
    logoUrl: string;
    name: string;
    radius: string;
    supportEmail: string;
    tokens: Record<ThemeMode, Record<BrandToken, string>>;
}

const blank = z.literal("");
const tokenFields = z.object(
    Object.fromEntries(brandTokens.map((t) => [t, z.union([blank, hexSchema])]))
);

const hostSeparator = /[\s,]+/u;

/** Hosts as typed: split on commas and spaces, lowercased. */
export function splitHosts(value: string): string[] {
    return value
        .split(hostSeparator)
        .map((h) => h.trim().toLowerCase())
        .filter(Boolean);
}

const formSchema = z.object({
    name: z.string().trim().min(1, "Name is required").max(80),
    hosts: z
        .string()
        .refine(
            (v) => splitHosts(v).every((h) => hostSchema.safeParse(h).success),
            "Use host names without port, such as beta.example.com"
        ),
    listed: z.boolean(),
    logoUrl: z.union([blank, assetUrlSchema]),
    logoDarkUrl: z.union([blank, assetUrlSchema]),
    faviconUrl: z.union([blank, assetUrlSchema]),
    supportEmail: z.union([blank, z.email()]),
    color: z.union([blank, hexSchema]),
    defaultMode: z.enum(colorModes),
    radius: z.union([
        blank,
        z
            .string()
            .regex(/^\d*\.?\d+$/u, "Use a number of rem")
            .refine((v) => Number(v) <= 2, "At most 2 rem"),
    ]),
    tokens: z.object({ light: tokenFields, dark: tokenFields }),
});

/** Contrast is checked on what would be saved, so errors match the server's. */
export const brandFormSchema = formSchema.superRefine((v, ctx) =>
    refineBrand(fromForm(v as BrandForm), ctx)
) as unknown as z.ZodType<BrandForm, BrandForm>;

const emptyTokens = () =>
    Object.fromEntries(brandTokens.map((t) => [t, ""])) as Record<
        BrandToken,
        string
    >;

export function toForm(
    brand: Brand & { name?: string; hosts?: string[]; listed?: boolean }
): BrandForm {
    const tokens = {} as BrandForm["tokens"];
    for (const mode of themeModes) {
        tokens[mode] = { ...emptyTokens(), ...brand.tokens?.[mode] };
    }
    return {
        name: brand.name ?? "",
        hosts: (brand.hosts ?? []).join(", "),
        listed: brand.listed ?? false,
        logoUrl: brand.logoUrl ?? "",
        logoDarkUrl: brand.logoDarkUrl ?? "",
        faviconUrl: brand.faviconUrl ?? "",
        supportEmail: brand.supportEmail ?? "",
        color: brand.color ?? "",
        defaultMode: brand.defaultMode,
        radius: brand.radius === undefined ? "" : String(brand.radius),
        tokens,
    };
}

export function fromForm(v: BrandForm): Brand {
    const out: Brand = { defaultMode: v.defaultMode };
    for (const k of [
        "logoUrl",
        "logoDarkUrl",
        "faviconUrl",
        "supportEmail",
        "color",
    ] as const) {
        if (v[k]) {
            out[k] = v[k];
        }
    }
    if (v.radius) {
        out.radius = Number(v.radius);
    }
    const tokens: NonNullable<Brand["tokens"]> = {};
    for (const mode of themeModes) {
        const set = Object.fromEntries(
            Object.entries(v.tokens[mode]).filter(([, value]) => value)
        );
        if (Object.keys(set).length) {
            tokens[mode] = set;
        }
    }
    if (Object.keys(tokens).length) {
        out.tokens = tokens;
    }
    return out;
}

/** The Brand's name, hosts and listing, as saved. */
export function identityOf(v: BrandForm) {
    return {
        name: v.name.trim(),
        hosts: [...new Set(splitHosts(v.hosts))],
        listed: v.listed,
    };
}

/** Every token's CSS value for a mode as the apps would apply it. */
export function themeValues(
    brand: Brand,
    mode: ThemeMode
): Record<BrandToken | "radius", string> {
    const theme = resolveTheme(brand);
    const merged = { ...defaultTokens[mode], ...theme[mode] };
    const out = { radius: theme.radius ?? "0.625rem" } as Record<
        BrandToken | "radius",
        string
    >;
    for (const t of brandTokens) {
        out[t] = merged[t];
    }
    return out;
}

/** A CSS colour as #rrggbb, or null when it has alpha or does not parse. */
export function asHex(value: string): string | null {
    if (value.includes("/")) {
        return null;
    }
    const rgb = parseColor(value);
    return rgb ? toHex(rgb) : null;
}
