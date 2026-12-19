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
    it("is empty by default", () => {
        expect(brandSchema.parse({})).toEqual({});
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
        expect(brandView("Acme", {})).toEqual({
            name: "Acme",
            logoUrl: null,
            logoDarkUrl: null,
            faviconUrl: null,
            supportEmail: null,
        });
    });
});
