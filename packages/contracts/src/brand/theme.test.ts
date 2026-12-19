import { describe, expect, it } from "vitest";
import { contrast, parseColor } from "./color.ts";
import {
    checkContrast,
    contrastIssues,
    contrastMessage,
    deriveTokens,
    formatRatio,
    resolveTheme,
    themeCss,
} from "./theme.ts";

const ratio = (a: string, b: string) => {
    const x = parseColor(a);
    const y = parseColor(b);
    if (!(x && y)) {
        throw new Error(`${a} ${b}`);
    }
    return contrast(x, y);
};

describe("checkContrast", () => {
    it("passes every pair on the shipped theme", () => {
        expect(checkContrast({}).filter((r) => !r.pass)).toEqual([]);
    });
});

describe("deriveTokens", () => {
    it.each([
        "#e11d48",
        "#0f766e",
        "#1e3a8a",
        "#7c3aed",
        "#ca8a04",
        "#16a34a",
        "#000000",
        "#ffffff",
    ])("gives %s readable foregrounds in both modes", (hex) => {
        const d = deriveTokens(hex);
        for (const mode of ["light", "dark"] as const) {
            const t = d[mode];
            expect(
                ratio(t.brand ?? "", t["brand-foreground"] ?? "")
            ).toBeGreaterThanOrEqual(4.5);
            expect(
                ratio(t.primary ?? "", t["primary-foreground"] ?? "")
            ).toBeGreaterThanOrEqual(4.5);
        }
    });

    it("keeps the hex in light mode and lifts it in dark mode", () => {
        const d = deriveTokens("#1e3a8a");
        expect(d.light.brand).toBe("#1e3a8a");
        expect(ratio(d.dark.brand ?? "", "oklch(0.145 0 0)")).toBeGreaterThan(
            ratio("#1e3a8a", "oklch(0.145 0 0)")
        );
    });
});

describe("contrastIssues", () => {
    it("blames the brand colour when a derived token fails", () => {
        const issues = contrastIssues({ color: "#fff59d" });
        expect(issues.length).toBeGreaterThan(0);
        expect(issues[0]?.path).toEqual(["color"]);
        expect(issues[0]?.message).toContain("light mode");
    });

    it("passes a dark, saturated brand colour", () => {
        expect(contrastIssues({ color: "#e11d48" })).toEqual([]);
    });

    it("blames the override when an override fails", () => {
        const issues = contrastIssues({
            tokens: { dark: { background: "#ffffff" } },
        });
        expect(
            issues.some((i) => i.path.join(".") === "tokens.dark.background")
        ).toBe(true);
    });
});

describe("resolveTheme", () => {
    it("lets an override win over the derived value", () => {
        const t = resolveTheme({
            color: "#e11d48",
            tokens: { light: { primary: "#111111" } },
        });
        expect(t.light.primary).toBe("#111111");
        expect(t.light.brand).toBe("#e11d48");
    });

    it("is empty without colour or overrides", () => {
        expect(resolveTheme({})).toEqual({ light: {}, dark: {}, radius: null });
    });
});

describe("themeCss", () => {
    it("scopes each mode so light overrides stay out of dark", () => {
        const css = themeCss({
            light: { background: "#fafafa" },
            dark: { brand: "#88ccff" },
            radius: "0.25rem",
        });
        expect(css).toBe(
            ":root:root{--radius:0.25rem;}:root:not(.dark){--background:#fafafa;}:root.dark{--brand:#88ccff;}"
        );
    });
});

describe("formatRatio", () => {
    it("rounds down so a fail never reads as the minimum", () => {
        expect(formatRatio(4.496)).toBe("4.49");
        expect(formatRatio(2.999)).toBe("2.99");
        expect(formatRatio(17.7)).toBe("17.70");
    });

    it("is used in the contrast message", () => {
        expect(
            contrastMessage({
                fg: "foreground",
                bg: "background",
                mode: "light",
                ratio: 4.496,
                min: 4.5,
                pass: false,
                path: [],
            })
        ).toBe("foreground on background is 4.49:1 in light mode; needs 4.5:1");
    });
});
