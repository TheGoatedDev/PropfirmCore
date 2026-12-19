import {
    contrast,
    oklchToHex,
    parseColor,
    parseHex,
    rgbToOklch,
} from "./color.ts";

export const colorModes = ["light", "dark", "system"] as const;
export const themeModes = ["light", "dark"] as const;
export type ColorMode = (typeof colorModes)[number];
export type ThemeMode = (typeof themeModes)[number];

/** Tokens a Firm may override. Status and chart colours stay fixed. */
export const brandTokens = [
    "background",
    "foreground",
    "card",
    "card-foreground",
    "popover",
    "popover-foreground",
    "primary",
    "primary-foreground",
    "secondary",
    "secondary-foreground",
    "muted",
    "muted-foreground",
    "accent",
    "accent-foreground",
    "brand",
    "brand-foreground",
    "border",
    "input",
    "ring",
] as const;
export type BrandToken = (typeof brandTokens)[number];

const statusTokens = [
    "destructive",
    "success",
    "warning",
    "flag",
    "info",
] as const;
type StatusToken = (typeof statusTokens)[number];
type Token = BrandToken | StatusToken;

/** The shipped theme. Keep in step with `packages/ui` globals.css. */
export const defaultTokens: Record<ThemeMode, Record<Token, string>> = {
    light: {
        background: "oklch(1 0 0)",
        foreground: "oklch(0.145 0 0)",
        card: "oklch(1 0 0)",
        "card-foreground": "oklch(0.145 0 0)",
        popover: "oklch(1 0 0)",
        "popover-foreground": "oklch(0.145 0 0)",
        primary: "oklch(0.205 0 0)",
        "primary-foreground": "oklch(0.985 0 0)",
        secondary: "oklch(0.97 0 0)",
        "secondary-foreground": "oklch(0.205 0 0)",
        muted: "oklch(0.97 0 0)",
        "muted-foreground": "oklch(0.556 0 0)",
        accent: "oklch(0.97 0 0)",
        "accent-foreground": "oklch(0.205 0 0)",
        brand: "oklch(0.48 0.08 195)",
        "brand-foreground": "oklch(0.985 0 0)",
        border: "oklch(0.922 0 0)",
        input: "oklch(0.922 0 0)",
        ring: "oklch(0.708 0 0)",
        destructive: "oklch(0.54 0.22 27)",
        success: "oklch(0.5 0.12 155)",
        warning: "oklch(0.52 0.115 65)",
        flag: "oklch(0.5 0.18 300)",
        info: "oklch(0.5 0.14 255)",
    },
    dark: {
        background: "oklch(0.145 0 0)",
        foreground: "oklch(0.985 0 0)",
        card: "oklch(0.205 0 0)",
        "card-foreground": "oklch(0.985 0 0)",
        popover: "oklch(0.205 0 0)",
        "popover-foreground": "oklch(0.985 0 0)",
        primary: "oklch(0.922 0 0)",
        "primary-foreground": "oklch(0.205 0 0)",
        secondary: "oklch(0.269 0 0)",
        "secondary-foreground": "oklch(0.985 0 0)",
        muted: "oklch(0.269 0 0)",
        "muted-foreground": "oklch(0.708 0 0)",
        accent: "oklch(0.269 0 0)",
        "accent-foreground": "oklch(0.985 0 0)",
        brand: "oklch(0.74 0.1 195)",
        "brand-foreground": "oklch(0.145 0 0)",
        border: "oklch(1 0 0 / 10%)",
        input: "oklch(1 0 0 / 15%)",
        ring: "oklch(0.556 0 0)",
        destructive: "oklch(0.704 0.191 22.216)",
        success: "oklch(0.8 0.14 155)",
        warning: "oklch(0.84 0.13 80)",
        flag: "oklch(0.8 0.115 300)",
        info: "oklch(0.8 0.1 250)",
    },
};

export type TokenMap = Partial<Record<BrandToken, string>>;
export interface ThemeInput {
    color?: string;
    radius?: number;
    tokens?: Partial<Record<ThemeMode, TokenMap>>;
}
export interface Theme {
    dark: TokenMap;
    light: TokenMap;
    radius: string | null;
}

const lightText = "#fafafa";
const darkText = "#0a0a0a";

/** The text colour, near white or near black, that reads best on `bg`. */
export function foregroundFor(bg: string): string {
    const rgb = parseHex(bg);
    if (!rgb) {
        return darkText;
    }
    const light = parseHex(lightText) as NonNullable<
        ReturnType<typeof parseHex>
    >;
    const dark = parseHex(darkText) as NonNullable<ReturnType<typeof parseHex>>;
    return contrast(rgb, light) >= contrast(rgb, dark) ? lightText : darkText;
}

/** Brand, primary and ring for each mode from one hex. Dark mode lifts lightness. */
export function deriveTokens(color: string): Record<ThemeMode, TokenMap> {
    const rgb = parseHex(color);
    if (!rgb) {
        return { light: {}, dark: {} };
    }
    const c = rgbToOklch(rgb);
    const dark = oklchToHex({ ...c, l: Math.min(0.9, Math.max(0.72, c.l)) });
    const set = (hex: string): TokenMap => ({
        brand: hex,
        "brand-foreground": foregroundFor(hex),
        primary: hex,
        "primary-foreground": foregroundFor(hex),
        ring: hex,
    });
    return { light: set(color.toLowerCase()), dark: set(dark) };
}

/** Derived tokens, then the Firm's own overrides. Only what differs from the shipped theme. */
export function resolveTheme(input: ThemeInput): Theme {
    const derived = input.color
        ? deriveTokens(input.color)
        : { light: {}, dark: {} };
    return {
        light: { ...derived.light, ...input.tokens?.light },
        dark: { ...derived.dark, ...input.tokens?.dark },
        radius: input.radius === undefined ? null : `${input.radius}rem`,
    };
}

interface Pair {
    bg: Token;
    fg: Token;
    min: number;
}

/** Text pairs need 4.5:1; primary and brand against the page need 3:1 (WCAG 2.2 AA). */
export const contrastPairs: Pair[] = [
    { bg: "background", fg: "foreground", min: 4.5 },
    { bg: "card", fg: "card-foreground", min: 4.5 },
    { bg: "popover", fg: "popover-foreground", min: 4.5 },
    { bg: "primary", fg: "primary-foreground", min: 4.5 },
    { bg: "secondary", fg: "secondary-foreground", min: 4.5 },
    { bg: "accent", fg: "accent-foreground", min: 4.5 },
    { bg: "brand", fg: "brand-foreground", min: 4.5 },
    { bg: "background", fg: "muted-foreground", min: 4.5 },
    { bg: "background", fg: "primary", min: 3 },
    { bg: "background", fg: "brand", min: 3 },
    ...statusTokens.map((fg) => ({ bg: "background" as const, fg, min: 4.5 })),
];

export interface ContrastResult {
    bg: Token;
    fg: Token;
    min: number;
    mode: ThemeMode;
    pass: boolean;
    /** Where to point the error: the override, else the brand colour. */
    path: (string | number)[];
    ratio: number;
}

const isBrandToken = (t: Token): t is BrandToken =>
    (brandTokens as readonly string[]).includes(t);

function errorPath(
    mode: ThemeMode,
    bg: Token,
    fg: Token,
    overridden: Token | undefined,
    fromColor: boolean
): (string | number)[] {
    if (overridden) {
        return ["tokens", mode, overridden];
    }
    if (fromColor) {
        return ["color"];
    }
    return ["tokens", mode, isBrandToken(bg) ? bg : fg];
}

export function checkContrast(input: ThemeInput): ContrastResult[] {
    const theme = resolveTheme(input);
    const derived = input.color ? deriveTokens(input.color) : null;
    const out: ContrastResult[] = [];
    for (const mode of themeModes) {
        const tokens = { ...defaultTokens[mode], ...theme[mode] };
        for (const { bg, fg, min } of contrastPairs) {
            const a = parseColor(tokens[bg]);
            const b = parseColor(tokens[fg]);
            if (!(a && b)) {
                continue;
            }
            const ratio = contrast(a, b);
            const own = input.tokens?.[mode] ?? {};
            const overridden = [fg, bg].find(
                (t) => isBrandToken(t) && own[t] !== undefined
            );
            const fromColor = [fg, bg].some(
                (t) => isBrandToken(t) && derived?.[mode][t] !== undefined
            );
            out.push({
                mode,
                bg,
                fg,
                ratio,
                min,
                pass: ratio >= min,
                path: errorPath(mode, bg, fg, overridden, fromColor),
            });
        }
    }
    return out;
}

/** Two decimals, rounded down so a fail never reads as the minimum. */
export function formatRatio(ratio: number): string {
    return (Math.floor(ratio * 100) / 100).toFixed(2);
}

export function contrastMessage(r: ContrastResult): string {
    return `${r.fg} on ${r.bg} is ${formatRatio(r.ratio)}:1 in ${r.mode} mode; needs ${r.min}:1`;
}

/** Every pair that fails, as Zod issue inputs. */
export function contrastIssues(
    input: ThemeInput
): { path: (string | number)[]; message: string }[] {
    return checkContrast(input)
        .filter((r) => !r.pass)
        .map((r) => ({ path: r.path, message: contrastMessage(r) }));
}

/** CSS that applies a theme over the shipped one. */
export function themeCss(theme: Theme): string {
    const decl = (m: TokenMap) =>
        Object.entries(m)
            .map(([k, v]) => `--${k}:${v};`)
            .join("");
    const radius = theme.radius ? `:root:root{--radius:${theme.radius};}` : "";
    // Light rules must not leak into dark mode, so each mode gets its own selector.
    return `${radius}:root:not(.dark){${decl(theme.light)}}:root.dark{${decl(theme.dark)}}`;
}
