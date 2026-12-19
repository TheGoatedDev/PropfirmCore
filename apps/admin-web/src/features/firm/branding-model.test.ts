import { describe, expect, it } from "vitest";
import { asHex, fromForm, themeValues, toForm } from "./branding-model.ts";

describe("branding form model", () => {
    it("round-trips a brand and drops blanks", () => {
        const brand = {
            logoUrl: "/logo.svg",
            color: "#e11d48",
            defaultMode: "dark" as const,
            radius: 0.25,
            tokens: { dark: { background: "#101418" } },
        };
        expect(fromForm(toForm(brand))).toEqual(brand);
        expect(fromForm(toForm({ defaultMode: "system" }))).toEqual({
            defaultMode: "system",
        });
    });

    it("gives every token's applied value for a mode", () => {
        const v = themeValues(
            {
                defaultMode: "system",
                color: "#e11d48",
                tokens: { light: { background: "#fafafa" } },
            },
            "light",
        );
        expect(v.background).toBe("#fafafa");
        expect(v.brand).toBe("#e11d48");
        expect(v.foreground).toBe("oklch(0.145 0 0)");
        expect(v.radius).toBe("0.625rem");
    });

    it("shows hex only for opaque colours", () => {
        expect(asHex("oklch(1 0 0)")).toBe("#ffffff");
        expect(asHex("oklch(1 0 0 / 10%)")).toBeNull();
    });
});
