import { describe, expect, it } from "vitest";
import {
    contrast,
    oklchToHex,
    parseColor,
    parseHex,
    rgbToOklch,
    toHex,
} from "./color.ts";

const hexColor = /^#[0-9a-f]{6}$/u;

const rgb = (hex: string) => {
    const v = parseHex(hex);
    if (!v) {
        throw new Error(hex);
    }
    return v;
};

describe("contrast", () => {
    it("matches known WCAG ratios", () => {
        expect(contrast(rgb("#000000"), rgb("#ffffff"))).toBeCloseTo(21, 5);
        expect(contrast(rgb("#ffffff"), rgb("#ffffff"))).toBe(1);
        expect(contrast(rgb("#767676"), rgb("#ffffff"))).toBeCloseTo(4.54, 2);
        expect(contrast(rgb("#949494"), rgb("#ffffff"))).toBeCloseTo(3.03, 2);
    });
});

describe("oklch", () => {
    it("round-trips hex through oklch", () => {
        for (const hex of ["#e11d48", "#0f766e", "#fff59d", "#1e3a8a"]) {
            expect(oklchToHex(rgbToOklch(rgb(hex)))).toBe(hex);
        }
    });

    it("reads white and black", () => {
        expect(rgbToOklch(rgb("#ffffff")).l).toBeCloseTo(1, 3);
        expect(rgbToOklch(rgb("#000000")).l).toBeCloseTo(0, 3);
    });

    it("pulls chroma in until the colour fits sRGB", () => {
        const hex = oklchToHex({ l: 0.8, c: 0.4, h: 30 });
        expect(hex).toMatch(hexColor);
    });
});

describe("parseColor", () => {
    it("parses hex and oklch, ignoring alpha", () => {
        expect(toHex(parseColor("#E11D48") ?? [0, 0, 0])).toBe("#e11d48");
        expect(toHex(parseColor("oklch(1 0 0)") ?? [0, 0, 0])).toBe("#ffffff");
        expect(toHex(parseColor("oklch(0.145 0 0)") ?? [0, 0, 0])).toBe(
            "#0a0a0a"
        );
        expect(parseColor("oklch(1 0 0 / 10%)")).not.toBeNull();
        expect(parseColor("oklch(50% 0.1 200)")).not.toBeNull();
    });

    it("refuses anything else", () => {
        expect(parseColor("red")).toBeNull();
        expect(parseColor("#fff")).toBeNull();
    });
});
