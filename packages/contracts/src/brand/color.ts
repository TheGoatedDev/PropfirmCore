/** sRGB channels, 0 to 1, gamma encoded. */
export type Rgb = [number, number, number];
export type Oklch = { l: number; c: number; h: number };

export function parseHex(hex: string): Rgb | null {
    const m = /^#([0-9a-f]{6})$/i.exec(hex);
    if (!m?.[1]) return null;
    const n = Number.parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(
        (v) => v / 255,
    ) as Rgb;
}

export function toHex(rgb: Rgb): string {
    return `#${rgb
        .map((v) =>
            Math.round(Math.min(1, Math.max(0, v)) * 255)
                .toString(16)
                .padStart(2, "0"),
        )
        .join("")}`;
}

const toLinear = (v: number) =>
    v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
const fromLinear = (v: number) =>
    v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;

export function rgbToOklch(rgb: Rgb): Oklch {
    const [r, g, b] = rgb.map(toLinear) as Rgb;
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
    const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    const h = (Math.atan2(B, A) * 180) / Math.PI;
    return { l: L, c: Math.hypot(A, B), h: h < 0 ? h + 360 : h };
}

/** Unclamped: a channel outside 0..1 means out of the sRGB gamut. */
export function oklchToRgb({ l: L, c, h }: Oklch): Rgb {
    const rad = (h * Math.PI) / 180;
    const A = c * Math.cos(rad);
    const B = c * Math.sin(rad);
    const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
    const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
    const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
    return [
        4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ].map(fromLinear) as Rgb;
}

const inGamut = (rgb: Rgb) => rgb.every((v) => v >= -1e-4 && v <= 1 + 1e-4);

/** Lowers chroma until the colour fits sRGB. Keeps lightness and hue. */
export function oklchToHex(c: Oklch): string {
    let lo = 0;
    let hi = c.c;
    if (inGamut(oklchToRgb(c))) return toHex(oklchToRgb(c));
    for (let i = 0; i < 24; i++) {
        const mid = (lo + hi) / 2;
        if (inGamut(oklchToRgb({ ...c, c: mid }))) lo = mid;
        else hi = mid;
    }
    return toHex(oklchToRgb({ ...c, c: lo }));
}

/** `#rrggbb` or `oklch(L C H)` / `oklch(L C H / a)`. Alpha is ignored. */
export function parseColor(value: string): Rgb | null {
    const hex = parseHex(value);
    if (hex) return hex;
    const m =
        /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)\s*(?:\/[^)]*)?\)$/i.exec(
            value.trim(),
        );
    if (!m) return null;
    const l = Number(m[1]) / (m[2] ? 100 : 1);
    return oklchToRgb({ l, c: Number(m[3]), h: Number(m[4]) }).map((v) =>
        Math.min(1, Math.max(0, v)),
    ) as Rgb;
}

export function luminance(rgb: Rgb): number {
    const [r, g, b] = rgb.map(toLinear) as Rgb;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast ratio, 1 to 21. */
export function contrast(a: Rgb, b: Rgb): number {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [
        number,
        number,
    ];
    return (hi + 0.05) / (lo + 0.05);
}
