/** sRGB channels, 0 to 1, gamma encoded. */
export type Rgb = [number, number, number];
export interface Oklch {
    c: number;
    h: number;
    l: number;
}

export function parseHex(hex: string): Rgb | null {
    const m = /^#([0-9a-f]{6})$/iu.exec(hex);
    if (!m?.[1]) {
        return null;
    }
    const n = Number.parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(
        (v) => v / 255
    ) as Rgb;
}

export function toHex(rgb: Rgb): string {
    return `#${rgb
        .map((v) =>
            Math.round(Math.min(1, Math.max(0, v)) * 255)
                .toString(16)
                .padStart(2, "0")
        )
        .join("")}`;
}

const toLinear = (v: number) =>
    v <= 0.040_45 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
const fromLinear = (v: number) =>
    v <= 0.003_130_8 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;

export function rgbToOklch(rgb: Rgb): Oklch {
    const [r, g, b] = rgb.map(toLinear) as Rgb;
    const l = Math.cbrt(
        0.412_221_470_8 * r + 0.536_332_536_3 * g + 0.051_445_992_9 * b
    );
    const m = Math.cbrt(
        0.211_903_498_2 * r + 0.680_699_545_1 * g + 0.107_396_956_6 * b
    );
    const s = Math.cbrt(
        0.088_302_461_9 * r + 0.281_718_837_6 * g + 0.629_978_700_5 * b
    );
    const L = 0.210_454_255_3 * l + 0.793_617_785 * m - 0.004_072_046_8 * s;
    const A = 1.977_998_495_1 * l - 2.428_592_205 * m + 0.450_593_709_9 * s;
    const B = 0.025_904_037_1 * l + 0.782_771_766_2 * m - 0.808_675_766 * s;
    const h = (Math.atan2(B, A) * 180) / Math.PI;
    return { l: L, c: Math.hypot(A, B), h: h < 0 ? h + 360 : h };
}

/** Unclamped: a channel outside 0..1 means out of the sRGB gamut. */
export function oklchToRgb({ l: L, c, h }: Oklch): Rgb {
    const rad = (h * Math.PI) / 180;
    const A = c * Math.cos(rad);
    const B = c * Math.sin(rad);
    const l = (L + 0.396_337_777_4 * A + 0.215_803_757_3 * B) ** 3;
    const m = (L - 0.105_561_345_8 * A - 0.063_854_172_8 * B) ** 3;
    const s = (L - 0.089_484_177_5 * A - 1.291_485_548 * B) ** 3;
    return [
        4.076_741_662_1 * l - 3.307_711_591_3 * m + 0.230_969_929_2 * s,
        -1.268_438_004_6 * l + 2.609_757_401_1 * m - 0.341_319_396_5 * s,
        -0.004_196_086_3 * l - 0.703_418_614_7 * m + 1.707_614_701 * s,
    ].map(fromLinear) as Rgb;
}

const inGamut = (rgb: Rgb) => rgb.every((v) => v >= -1e-4 && v <= 1 + 1e-4);

/** Lowers chroma until the colour fits sRGB. Keeps lightness and hue. */
export function oklchToHex(c: Oklch): string {
    let lo = 0;
    let hi = c.c;
    if (inGamut(oklchToRgb(c))) {
        return toHex(oklchToRgb(c));
    }
    for (let i = 0; i < 24; i++) {
        const mid = (lo + hi) / 2;
        if (inGamut(oklchToRgb({ ...c, c: mid }))) {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    return toHex(oklchToRgb({ ...c, c: lo }));
}

/** `#rrggbb` or `oklch(L C H)` / `oklch(L C H / a)`. Alpha is ignored. */
export function parseColor(value: string): Rgb | null {
    const hex = parseHex(value);
    if (hex) {
        return hex;
    }
    const m =
        /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)\s*(?:\/[^)]*)?\)$/iu.exec(
            value.trim()
        );
    if (!m) {
        return null;
    }
    const l = Number(m[1]) / (m[2] ? 100 : 1);
    return oklchToRgb({ l, c: Number(m[3]), h: Number(m[4]) }).map((v) =>
        Math.min(1, Math.max(0, v))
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
