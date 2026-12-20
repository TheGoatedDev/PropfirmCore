import { describe, expect, it } from "vitest";
import { brandForHost, brandSchema, brandView, isAssetUrl } from "./index.ts";

describe("isAssetUrl", () => {
    it.each(["https://cdn.example.com/logo.svg", "/brand/logo.png"])(
        "accepts %s",
        (url) => {
            expect(isAssetUrl(url)).toBe(true);
        }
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
            false
        );
    });
});

const main = {
    id: "main",
    name: "Acme",
    hosts: ["acme.test"],
    listed: false,
    defaultMode: "system" as const,
};
const beta = {
    ...main,
    id: "beta",
    name: "Beta",
    hosts: ["beta.test", "b.test"],
};

describe("brandView", () => {
    it("names the Firm when the Brand's name differs", () => {
        expect(brandView("Acme", beta).firmName).toBe("Acme");
    });

    it("lists only listed siblings, at their first host", () => {
        const hidden = { ...beta, id: "gamma", name: "Gamma" };
        const all = [main, { ...beta, listed: true }, hidden];
        expect(brandView("Acme", main, all).siblings).toEqual([
            { name: "Beta", url: "https://beta.test" },
        ]);
        expect(brandView("Acme", all[1] ?? beta, all).siblings).toEqual([]);
    });

    it("sends nulls for unset fields", () => {
        expect(brandView("Acme", main)).toEqual({
            name: "Acme",
            firmName: null,
            siblings: [],
            logoUrl: null,
            logoDarkUrl: null,
            faviconUrl: null,
            supportEmail: null,
            defaultMode: "system",
            theme: { light: {}, dark: {}, radius: null },
        });
    });
});

describe("brandForHost", () => {
    const all = [main, beta];
    it.each([
        ["beta.test", "beta"],
        ["B.TEST", "beta"],
        ["beta.test:8080", "beta"],
        ["beta.test.", "beta"],
        ["acme.test", "main"],
        ["unknown.test", "main"],
        ["", "main"],
        [null, "main"],
    ])("%s picks %s", (host, id) => {
        expect(brandForHost(all, host).id).toBe(id);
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
