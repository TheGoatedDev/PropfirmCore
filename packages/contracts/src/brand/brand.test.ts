import { describe, expect, it } from "vitest";
import { brandSchema, brandView, isAssetUrl } from "./index.ts";

describe("isAssetUrl", () => {
    it.each(["https://cdn.example.com/logo.svg", "/brand/logo.png"])(
        "accepts %s",
        (url) => {
            expect(isAssetUrl(url)).toBe(true);
        },
    );

    it.each([
        "http://example.com/logo.png",
        "javascript:alert(1)",
        "data:image/png;base64,AAAA",
        "//evil.example.com/logo.png",
        "/\\evil.example.com/logo.png",
        "logo.png",
        "",
    ])("rejects %s", (url) => {
        expect(isAssetUrl(url)).toBe(false);
    });
});

describe("brandSchema", () => {
    it("defaults to system mode and nothing else", () => {
        expect(brandSchema.parse({})).toEqual({ defaultMode: "system" });
    });

    it("rejects a colour that is not #rrggbb", () => {
        expect(brandSchema.safeParse({ color: "red" }).success).toBe(false);
        expect(brandSchema.safeParse({ color: "#e11d48" }).success).toBe(true);
    });

    it("names the bad field", () => {
        const r = brandSchema.safeParse({ logoUrl: "javascript:alert(1)" });
        expect(r.success).toBe(false);
        expect(r.error?.issues[0]?.path).toEqual(["logoUrl"]);
    });

    it("rejects a bad support email", () => {
        expect(brandSchema.safeParse({ supportEmail: "nope" }).success).toBe(
            false,
        );
    });
});

describe("brandView", () => {
    it("sends nulls for unset fields", () => {
        expect(brandView("Acme", { defaultMode: "system" })).toEqual({
            name: "Acme",
            logoUrl: null,
            logoDarkUrl: null,
            faviconUrl: null,
            supportEmail: null,
            defaultMode: "system",
            theme: { light: {}, dark: {}, radius: null },
        });
    });
});

describe("brandSchema tokens", () => {
    it("takes overrides per mode and a radius", () => {
        const b = brandSchema.parse({
            tokens: { dark: { background: "#101418" } },
            radius: 0.25,
        });
        expect(b.tokens?.dark?.background).toBe("#101418");
        expect(brandView("Acme", b).theme).toEqual({
            light: {},
            dark: { background: "#101418" },
            radius: "0.25rem",
        });
    });

    it("refuses a token outside the allowlist", () => {
        const r = brandSchema.safeParse({
            tokens: { light: { warning: "#000000" } },
        });
        expect(r.success).toBe(false);
    });

    it("refuses a radius out of range", () => {
        expect(brandSchema.safeParse({ radius: 3 }).success).toBe(false);
    });
});
