import { firmToWire } from "@propfirmcore/contracts/firm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { saveFirmSlice } from "./firm-api.ts";

const replaceFirm = vi.hoisted(() => vi.fn());
const getFirm = vi.hoisted(() => vi.fn());
vi.mock("@propfirmcore/api-client", async (original) => ({
    ...(await original<object>()),
    getFirm,
    replaceFirm,
}));

const hostClash = /^host is already on another Brand$/u;
const stillHasProducts = /move or delete its products/u;

const live = {
    id: "acme",
    name: "Acme",
    dailyClose: { tz: "UTC", time: "17:00" },
    modules: {
        affiliates: false,
        kyc: { enabled: false, gate: "payout", provider: "manual" },
    },
    checkout: { provider: "manual", currency: "USD" },
    payout: { onUncoverable: "failApprove" },
    brands: [
        {
            id: "main",
            name: "Acme",
            hosts: [],
            listed: false,
            defaultMode: "system",
        },
        {
            id: "beta",
            name: "Beta",
            hosts: ["beta.test"],
            listed: false,
            defaultMode: "system",
        },
    ],
    brokers: [
        {
            id: "loopback",
            name: "Loopback",
            bridge: { provider: "loopback" },
            hasIngestKey: false,
            hasBridgeKey: false,
            bridgeDisabledAt: null,
        },
    ],
    products: [
        {
            id: "p1",
            name: "P1",
            brandId: "main",
            brokers: ["loopback"],
            phases: [
                {
                    name: "eval",
                    kind: "eval",
                    balance: 1000,
                    fee: 0,
                    ruleset: {
                        profitTarget: 0.1,
                        maxDrawdown: 0.1,
                        dailyDrawdown: 0.05,
                        minTradingDays: 0,
                    },
                },
            ],
        },
    ],
} as const;

beforeEach(() => {
    getFirm.mockResolvedValue({
        data: firmToWire(structuredClone(live) as never),
        response: new Response(null, { headers: { etag: '"1"' } }),
    });
});

describe("saveFirmSlice", () => {
    it("says what is wrong in words, not as a JSON dump of issues", async () => {
        const save = saveFirmSlice((firm) => ({
            ...firm,
            brands: firm.brands.map((b, i) =>
                i === 0 ? { ...b, hosts: ["beta.test"] } : b
            ),
        }));
        await expect(save).rejects.toThrow(hostClash);
        expect(replaceFirm).not.toHaveBeenCalled();
    });

    it("says why a Brand with Products cannot be removed", async () => {
        const save = saveFirmSlice((firm) => ({
            ...firm,
            brands: firm.brands.filter((b) => b.id !== "main"),
        }));
        await expect(save).rejects.toThrow(stillHasProducts);
        expect(replaceFirm).not.toHaveBeenCalled();
    });
});
