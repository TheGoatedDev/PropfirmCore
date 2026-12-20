import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import {
    firmConfigSchema,
    firmConfigWriteSchema,
    firmSeedSchema,
    firmSettingsSchema,
    refineFirmConfig,
    refineFirmSettings,
    upgradeFirmInput,
} from "./index.ts";

const needs3To1 = /needs 3:1/u;

// The schemas are plain shapes; an edge attaches the cross-field checks.
const parseFirmConfig = (input: unknown) =>
    firmConfigSchema.superRefine(refineFirmConfig).parse(input);
const parseFirmConfigWrite = (input: unknown) =>
    firmConfigWriteSchema.superRefine(refineFirmConfig).parse(input);

const valid = {
    id: "acme",
    name: "Acme",
    dailyClose: { tz: "America/New_York", time: "17:00" },
    modules: {
        affiliates: false,
        kyc: {
            enabled: false,
            gate: "payout" as const,
            provider: "manual" as const,
        },
    },
    checkout: { provider: "manual" as const, currency: "USD" },
    payout: { onUncoverable: "failApprove" as const },
    brands: [{ id: "main", name: "Acme" }],
    brokers: [
        { id: "loopback", name: "Loopback", bridge: { provider: "loopback" } },
    ],
    products: [
        {
            id: "50k",
            name: "50k one-step",
            brandId: "main",
            brokers: ["loopback"],
            phases: [
                {
                    name: "eval",
                    kind: "eval",
                    balance: 50_000,
                    fee: 99,
                    ruleset: {
                        profitTarget: 0.06,
                        maxDrawdown: 0.05,
                        dailyDrawdown: 0.02,
                        minTradingDays: 4,
                    },
                },
            ],
        },
    ],
};

const fundedProduct = {
    ...valid.products[0],
    phases: [
        ...valid.products[0].phases,
        {
            name: "funded",
            kind: "funded" as const,
            balance: 50_000,
            ruleset: {
                profitTarget: 0,
                maxDrawdown: 0.05,
                dailyDrawdown: 0.02,
                minTradingDays: 0,
            },
        },
    ],
    payout: { split: 0.8, mode: "debitOnApprove" as const },
};

describe("parseFirmConfig", () => {
    it("has no defaults: modules, checkout and payout are required", () => {
        for (const key of ["modules", "checkout", "payout"] as const) {
            const { [key]: _, ...rest } = valid;
            expect(firmConfigSchema.safeParse(rest).success).toBe(false);
        }
        expect(
            firmConfigSchema.safeParse({
                ...valid,
                modules: { ...valid.modules, kyc: { enabled: true } },
            }).success
        ).toBe(false);
    });

    it("parses a full config as sent", () => {
        const cfg = parseFirmConfig(valid);
        expect(cfg.modules).toEqual(valid.modules);
        expect(cfg.checkout).toEqual(valid.checkout);
        expect(cfg.payout).toEqual(valid.payout);
        expect(cfg.brokers).toEqual(valid.brokers);
    });

    it("leaves closeTrade out when a rule omits it", () => {
        const ruleset = {
            ...valid.products[0].phases[0].ruleset,
            weekend: { onBreach: "warn" as const },
        };
        const cfg = parseFirmConfig({
            ...valid,
            products: [
                {
                    ...valid.products[0],
                    phases: [{ ...valid.products[0].phases[0], ruleset }],
                },
            ],
        });
        expect(cfg.products[0]?.phases[0]?.ruleset.weekend).toEqual({
            onBreach: "warn",
        });
    });

    it("rejects webhook bridge without url", () => {
        expect(() =>
            parseFirmConfig({
                ...valid,
                brokers: [
                    { id: "w", name: "W", bridge: { provider: "webhook" } },
                ],
                products: [{ ...valid.products[0], brokers: ["w"] }],
            })
        ).toThrow();
    });

    it("parses webhook bridge with url", () => {
        const cfg = parseFirmConfig({
            ...valid,
            brokers: [
                {
                    id: "w",
                    name: "W",
                    bridge: {
                        provider: "webhook",
                        url: "https://bridge.example/hook",
                    },
                },
            ],
            products: [{ ...valid.products[0], brokers: ["w"] }],
        });
        expect(cfg.brokers[0]?.bridge).toEqual({
            provider: "webhook",
            url: "https://bridge.example/hook",
        });
    });

    it("rejects unknown product broker", () => {
        expect(() =>
            parseFirmConfig({
                ...valid,
                products: [{ ...valid.products[0], brokers: ["nope"] }],
            })
        ).toThrow();
    });

    it("rejects duplicate broker id", () => {
        expect(() =>
            parseFirmConfig({
                ...valid,
                brokers: [...valid.brokers, ...valid.brokers],
            })
        ).toThrow();
    });

    it("accepts freezeUntilApproved", () => {
        const cfg = parseFirmConfig({
            ...valid,
            products: [
                {
                    ...fundedProduct,
                    payout: { split: 0.8, mode: "freezeUntilApproved" },
                },
            ],
        });
        expect(cfg.products[0].payout?.mode).toBe("freezeUntilApproved");
    });

    it("rejects unknown payout mode", () => {
        expect(() =>
            parseFirmConfig({
                ...valid,
                products: [
                    {
                        ...fundedProduct,
                        payout: { split: 0.8, mode: "debitOnPaid" },
                    },
                ],
            })
        ).toThrow();
    });

    it("product onUncoverable overrides firm", () => {
        const cfg = parseFirmConfig({
            ...valid,
            payout: { onUncoverable: "failApprove" },
            products: [
                {
                    ...fundedProduct,
                    payout: {
                        split: 0.8,
                        mode: "debitOnApprove",
                        onUncoverable: "autoReject",
                    },
                },
            ],
        });
        expect(cfg.products[0].payout?.onUncoverable).toBe("autoReject");
    });

    it("rejects bad close time", () => {
        expect(() =>
            parseFirmConfig({
                ...valid,
                dailyClose: { tz: "UTC", time: "25:00" },
            })
        ).toThrow();
    });

    it("rejects an unknown timezone", () => {
        expect(() =>
            parseFirmConfig({
                ...valid,
                dailyClose: { tz: "Mars/Olympus", time: "17:00" },
            })
        ).toThrow();
    });

    it("accepts UTC and IANA zones", () => {
        for (const tz of ["UTC", "Europe/London", "Asia/Tokyo"]) {
            expect(
                parseFirmConfig({ ...valid, dailyClose: { tz, time: "17:00" } })
                    .dailyClose.tz
            ).toBe(tz);
        }
    });

    it("rejects a currency that is not ISO 4217", () => {
        for (const currency of ["dollars", "us", "xyz"]) {
            expect(() =>
                parseFirmConfig({
                    ...valid,
                    checkout: { provider: "manual", currency },
                })
            ).toThrow();
        }
    });

    it("rejects an unknown checkout provider", () => {
        expect(() =>
            parseFirmConfig({
                ...valid,
                checkout: { provider: "paypal", currency: "usd" },
            })
        ).toThrow();
    });

    it("rejects a blank or overlong firm name", () => {
        expect(() => parseFirmConfig({ ...valid, name: "   " })).toThrow();
        expect(() =>
            parseFirmConfig({ ...valid, name: "x".repeat(81) })
        ).toThrow();
    });

    it("validates firm settings without brokers or products", () => {
        const {
            brokers: _,
            products: __,
            ...settings
        } = parseFirmConfig(valid);
        const settingsInput =
            firmSettingsSchema.superRefine(refineFirmSettings);
        expect(settingsInput.parse(settings).name).toBe("Acme");
        expect(
            settingsInput.safeParse({
                ...settings,
                checkout: { provider: "manual", currency: "xyz" },
            }).success
        ).toBe(false);
        expect(
            settingsInput.safeParse({ ...settings, name: "  " }).success
        ).toBe(false);
    });

    it("rejects funded without payout spec", () => {
        expect(() =>
            parseFirmConfig({
                ...valid,
                products: [{ ...fundedProduct, payout: undefined }],
            })
        ).toThrow();
    });

    it("rejects payout spec without funded phase", () => {
        expect(() =>
            parseFirmConfig({
                ...valid,
                products: [
                    {
                        ...valid.products[0],
                        payout: { split: 0.8, mode: "debitOnApprove" },
                    },
                ],
            })
        ).toThrow();
    });

    it("write schema rejects broker keys", () => {
        expect(() =>
            parseFirmConfigWrite({
                ...valid,
                brokers: [{ ...valid.brokers[0], ingestKey: "k" }],
            })
        ).toThrow();
        expect(() =>
            parseFirmConfigWrite({
                ...valid,
                brokers: [{ ...valid.brokers[0], bridgeKey: "k" }],
            })
        ).toThrow();
    });

    it("write schema accepts read-only key flags", () => {
        const cfg = parseFirmConfigWrite({
            ...valid,
            brokers: [
                {
                    ...valid.brokers[0],
                    hasIngestKey: true,
                    hasBridgeKey: false,
                },
            ],
        });
        expect(cfg.brokers[0]?.id).toBe("loopback");
    });

    it("seed schema carries optional broker keys", () => {
        const seed = firmSeedSchema.parse({
            ...valid,
            brokers: [
                { ...valid.brokers[0], ingestKey: "dev", bridgeKey: "b" },
            ],
        });
        expect(seed.brokers[0]?.ingestKey).toBe("dev");
        expect(seed.brokers[0]?.bridgeKey).toBe("b");
        expect(
            firmSeedSchema.parse(valid).brokers[0]?.ingestKey
        ).toBeUndefined();
    });

    it("seed schema leaves the firm id to the server", () => {
        const { id: _, ...noId } = valid;
        expect(firmSeedSchema.parse(noId).id).toBeUndefined();
    });

    it("write schema allows omitted broker and product ids", () => {
        const { id: _b, ...broker } = valid.brokers[0];
        const { id: _p, ...product } = valid.products[0];
        const cfg = parseFirmConfigWrite({
            ...valid,
            brokers: [broker, valid.brokers[0]],
            products: [product],
        });
        expect(cfg.brokers[0]?.id).toBeUndefined();
        expect(cfg.products[0]?.id).toBeUndefined();
    });

    it("write schema rejects unknown broker refs", () => {
        const { id: _p, ...product } = valid.products[0];
        expect(() =>
            parseFirmConfigWrite({
                ...valid,
                products: [{ ...product, brokers: ["nope"] }],
            })
        ).toThrow();
    });

    it("parses firm.example.json", () => {
        const json = readFileSync(
            createRequire(import.meta.url).resolve(
                "@propfirmcore/config/firm.example.json"
            ),
            "utf8"
        );
        expect(parseFirmConfig(JSON.parse(json)).name).toBe("Acme");
    });
});

describe("brands", () => {
    it("refuses a brand colour that fails contrast, at brands.0.color", () => {
        const r = firmConfigSchema.safeParse({
            ...valid,
            brands: [{ id: "main", name: "Acme", color: "#fff59d" }],
        });
        expect(r.success).toBe(false);
        expect(r.error?.issues[0]?.path).toEqual(["brands", 0, "color"]);
        expect(r.error?.issues[0]?.message).toMatch(needs3To1);
    });

    it("defaults hosts, listed and mode", () => {
        expect(parseFirmConfig(valid).brands[0]).toEqual({
            id: "main",
            name: "Acme",
            hosts: [],
            listed: false,
            defaultMode: "system",
        });
    });

    it("rejects an unsafe logo URL", () => {
        const r = firmConfigSchema.safeParse({
            ...valid,
            brands: [
                {
                    id: "main",
                    name: "Acme",
                    logoUrl: "http://example.com/x.png",
                },
            ],
        });
        expect(r.success).toBe(false);
        expect(r.error?.issues[0]?.path).toEqual(["brands", 0, "logoUrl"]);
    });

    it("needs at least one Brand", () => {
        expect(
            firmConfigSchema.safeParse({ ...valid, brands: [] }).success
        ).toBe(false);
    });

    it("refuses a host with a port or capitals", () => {
        for (const host of ["beta.localhost:3000", "Beta.example.com"]) {
            const r = firmConfigSchema.safeParse({
                ...valid,
                brands: [{ id: "main", name: "Acme", hosts: [host] }],
            });
            expect(r.success).toBe(false);
        }
    });

    it("refuses a host on two Brands, at the second", () => {
        const r = firmConfigSchema.superRefine(refineFirmConfig).safeParse({
            ...valid,
            brands: [
                { id: "main", name: "Acme", hosts: ["acme.test"] },
                { id: "beta", name: "Beta", hosts: ["beta.test", "acme.test"] },
            ],
        });
        expect(r.success).toBe(false);
        expect(r.error?.issues.map((i) => i.path)).toEqual([
            ["brands", 1, "hosts", 1],
        ]);
    });

    it("refuses a duplicate Brand id", () => {
        const r = firmConfigSchema.superRefine(refineFirmConfig).safeParse({
            ...valid,
            brands: [
                { id: "main", name: "Acme" },
                { id: "main", name: "Beta" },
            ],
        });
        expect(r.error?.issues.map((i) => i.path)).toEqual([
            ["brands", 1, "id"],
        ]);
    });

    it("refuses a product on an unknown Brand, so a Brand with products cannot be removed", () => {
        const r = firmConfigSchema.superRefine(refineFirmConfig).safeParse({
            ...valid,
            products: [{ ...valid.products[0], brandId: "beta" }],
        });
        expect(r.error?.issues.map((i) => i.path)).toEqual([
            ["products", 0, "brandId"],
        ]);
    });
});

describe("upgradeFirmInput", () => {
    it("turns an old single brand into the default Brand named after the Firm", () => {
        const { brands: _, ...rest } = valid;
        const old = {
            ...rest,
            brand: { color: "#e11d48" },
            products: rest.products.map(({ brandId: _b, ...p }) => p),
        };
        const cfg = parseFirmConfig(upgradeFirmInput(old));
        expect(cfg.brands).toEqual([
            expect.objectContaining({
                id: "main",
                name: "Acme",
                color: "#e11d48",
            }),
        ]);
        expect(cfg.products[0]?.brandId).toBe("main");
    });

    it("leaves a config with brands alone", () => {
        expect(upgradeFirmInput(valid)).toBe(valid);
    });
});

describe("affiliates", () => {
    it("defaults the settings on a config without them", () => {
        expect(parseFirmConfig(valid).affiliates).toEqual({
            rate: 0.1,
            cookieDays: 30,
            windowMonths: 12,
        });
    });

    it("refuses a rate above 1 and a zero cookie window", () => {
        const r = firmConfigSchema.safeParse({
            ...valid,
            affiliates: { rate: 1.5, cookieDays: 0, windowMonths: 12 },
        });
        expect(r.error?.issues.map((i) => i.path)).toEqual([
            ["affiliates", "rate"],
            ["affiliates", "cookieDays"],
        ]);
    });

    it("keeps a product's own rate", () => {
        const [product] = valid.products;
        const parsed = parseFirmConfig({
            ...valid,
            products: [{ ...product, affiliate: { rate: 0.2 } }],
        });
        expect(parsed.products[0]?.affiliate).toEqual({ rate: 0.2 });
    });
});
