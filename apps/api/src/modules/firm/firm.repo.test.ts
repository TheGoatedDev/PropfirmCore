import { describe, expect, it } from "vitest";
import {
    assembleFirm,
    defaultFirmPath,
    loadFirmFromPath,
    missingInUse,
    seedKeys,
    unknownIds,
} from "./firm.repo.ts";
import { firmView } from "./firm.routes.ts";

const cfg = loadFirmFromPath(defaultFirmPath());

describe("missingInUse", () => {
    it("empty when all used ids remain", () => {
        expect(
            missingInUse(cfg, {
                products: ["50k"],
                brokers: ["loopback"],
            })
        ).toEqual([]);
    });

    it("names dropped products and brokers", () => {
        expect(
            missingInUse(cfg, {
                products: ["gone"],
                brokers: ["x"],
            })
        ).toEqual(["product gone", "broker x"]);
    });
});

describe("seedKeys", () => {
    it("hashes the ingest key and keeps the bridge key", () => {
        const keys = seedKeys({
            ...cfg,
            brokers: [
                { ...cfg.brokers[0], ingestKey: "dev", bridgeKey: "b" },
                { ...cfg.brokers[0], id: "bare" },
            ],
        });
        expect(keys.get("loopback")).toEqual({
            ingestKey: "dev",
            bridgeKey: "b",
        });
        expect(keys.has("bare")).toBe(false);
    });
});

describe("firmView", () => {
    it("flags which broker keys are set, never the keys", () => {
        const view = firmView(
            cfg,
            new Map([["loopback", { hasIngestKey: true, bridgeKey: null }]])
        );
        expect(view.brokers[0]).toEqual({
            ...cfg.brokers[0],
            hasIngestKey: true,
            hasBridgeKey: false,
            bridgeDisabledAt: null,
        });
        expect(firmView(cfg, new Map()).brokers[0]?.hasIngestKey).toBe(false);
    });

    it("shows when the bridge was disabled", () => {
        const at = new Date("2026-06-01T00:00:00Z");
        const view = firmView(
            cfg,
            new Map([
                [
                    "loopback",
                    {
                        hasIngestKey: true,
                        bridgeKey: null,
                        bridgeDisabledAt: at,
                    },
                ],
            ])
        );
        expect(view.brokers[0]?.bridgeDisabledAt).toBe(at.toISOString());
    });
});

describe("unknownIds", () => {
    it("empty when ids match live firm", () => {
        expect(unknownIds(cfg, cfg)).toEqual([]);
    });

    it("names ids not on the live firm", () => {
        expect(
            unknownIds(
                {
                    ...cfg,
                    brokers: [
                        ...cfg.brokers,
                        {
                            id: "nope",
                            name: "Nope",
                            bridge: { provider: "loopback" },
                        },
                    ],
                },
                cfg
            )
        ).toEqual(["broker nope"]);
    });

    it("ignores omitted ids", () => {
        const { id: _, ...broker } = cfg.brokers[0];
        expect(
            unknownIds({ ...cfg, brokers: [...cfg.brokers, broker] }, cfg)
        ).toEqual([]);
    });
});

const railed = {
    ...cfg,
    payout: {
        ...cfg.payout,
        rails: { bank: "webhook" as const, crypto: "usdc" as const },
        webhookUrl: "https://payer.example.com/payouts",
        chain: "base" as const,
        destinationHoldHours: 48,
    },
};

describe("assembleFirm", () => {
    it.each([
        ["example seed", cfg],
        ["payout rails", railed],
    ])("roundtrips %s", (_, seed) => {
        const { onUncoverable, ...payoutSettings } = seed.payout;
        const assembled = assembleFirm({
            firm: {
                id: seed.id,
                name: seed.name,
                dailyCloseTz: seed.dailyClose.tz,
                dailyCloseTime: seed.dailyClose.time,
                modulesAffiliates: seed.modules.affiliates,
                modulesKyc: seed.modules.kyc.enabled,
                modulesKycGate: seed.modules.kyc.gate,
                modulesKycProvider: seed.modules.kyc.provider,
                checkoutProvider: seed.checkout.provider,
                checkoutCurrency: seed.checkout.currency,
                payoutOnUncoverable: onUncoverable,
                payoutSettings,
                affiliatesRate: seed.affiliates.rate,
                affiliatesCookieDays: seed.affiliates.cookieDays,
                affiliatesWindowMonths: seed.affiliates.windowMonths,
            },
            // Out of order on purpose: position decides, not row order.
            brands: [
                {
                    id: "beta",
                    position: 1,
                    name: "Beta",
                    hosts: ["beta.test"],
                    listed: true,
                    brand: { color: "#e11d48" },
                },
                ...seed.brands.map(({ id, name, hosts, listed, ...brand }) => ({
                    id,
                    position: 0,
                    name,
                    hosts,
                    listed,
                    brand,
                })),
            ],
            brokers: seed.brokers.map((b, position) => ({
                id: b.id,
                name: b.name,
                position,
                bridgeProvider: b.bridge.provider,
                bridgeUrl: b.bridge.url ?? null,
                bridgeKey: null,
                bridgeKeyPrevious: null,
                bridgeKeyPreviousUntil: null,
                bridgeFailureCount: 0,
                bridgeDisabledAt: null,
            })),
            products: seed.products.map((p, position) => ({
                id: p.id,
                name: p.name,
                position,
                brandId: p.brandId,
                payoutSplit: p.payout?.split ?? null,
                payoutMode: p.payout?.mode ?? null,
                payoutOnUncoverable: p.payout?.onUncoverable ?? null,
                affiliateRate: p.affiliate?.rate ?? null,
            })),
            productBrokers: seed.products.flatMap((p) =>
                p.brokers.map((brokerId, position) => ({
                    productId: p.id,
                    brokerId,
                    position,
                }))
            ),
            phases: seed.products.flatMap((p) =>
                p.phases.map((ph, idx) => ({
                    productId: p.id,
                    idx,
                    name: ph.name,
                    kind: ph.kind,
                    balance: ph.balance,
                    fee: ph.fee ?? null,
                    profitTarget: ph.ruleset.profitTarget,
                    maxDrawdown: ph.ruleset.maxDrawdown,
                    dailyDrawdown: ph.ruleset.dailyDrawdown,
                    maxWarnings: ph.ruleset.maxWarnings ?? null,
                    consistency: ph.ruleset.consistency ?? null,
                    weekend: ph.ruleset.weekend ?? null,
                    maxLot: ph.ruleset.maxLot ?? null,
                    minTradingDays: ph.ruleset.minTradingDays,
                }))
            ),
        });
        expect(assembled).toEqual({
            ...seed,
            brands: [
                ...seed.brands,
                {
                    id: "beta",
                    name: "Beta",
                    hosts: ["beta.test"],
                    listed: true,
                    color: "#e11d48",
                    defaultMode: "system",
                },
            ],
        });
    });
});
