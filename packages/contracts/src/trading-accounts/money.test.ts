import { describe, expect, it } from "vitest";
import { firmFromWire, firmToWire } from "#/firm/index.ts";
import type { TradingAccount } from "./index.ts";
import { tradingAccountFromWire, tradingAccountToWire } from "./index.ts";

const account: TradingAccount = {
    id: "a1",
    userId: "u1",
    productId: "50k",
    phaseIndex: 0,
    status: "active",
    startBalance: 50_000,
    equity: 50_123.456,
    balance: 49_999.99,
    peakEquity: 50_200,
    dailyStartEquity: 50_000.5,
    tradingDayKey: "2026-01-01",
    tradingDays: [],
    dailyPnls: [{ day: "2026-01-01", pnl: -12.34 }],
    ruleset: {
        profitTarget: 0.1,
        maxDrawdown: 0.1,
        dailyDrawdown: 0.05,
        minTradingDays: 0,
    },
    brokerId: "loopback",
    brokerLogin: "a1",
    brokerPassword: "x",
};

describe("trading account money on the wire", () => {
    it("sends integer minor units with an upper-case currency", () => {
        const wire = tradingAccountToWire(account, "usd");
        expect(wire).toMatchObject({
            startBalance: 5_000_000,
            equity: 5_012_346,
            balance: 4_999_999,
            peakEquity: 5_020_000,
            dailyStartEquity: 5_000_050,
            dailyPnls: [{ day: "2026-01-01", pnl: -1234 }],
            currency: "USD",
        });
        expect(tradingAccountFromWire(wire).balance).toBe(49_999.99);
    });

    it("converts firm phase balance and fee in the firm currency", () => {
        const firm = {
            checkout: { currency: "jpy" },
            products: [{ phases: [{ balance: 5_000_000, fee: 9900 }] }],
        };
        expect(firmToWire(firm).products[0]?.phases[0]).toEqual({
            balance: 5_000_000,
            fee: 9900,
        });
        const usd = { ...firm, checkout: { currency: "USD" } };
        const wire = firmToWire(usd);
        expect(wire.products[0]?.phases[0]).toEqual({
            balance: 500_000_000,
            fee: 990_000,
        });
        expect(firmFromWire(wire)).toEqual(usd);
    });

    it("sends a trading day key not yet set as null", () => {
        const wire = tradingAccountToWire(
            { ...account, tradingDayKey: "" },
            "USD"
        );
        expect(wire.tradingDayKey).toBeNull();
        expect(tradingAccountFromWire(wire).tradingDayKey).toBe("");
    });

    it("sends and stores the firm currency upper case", () => {
        const firm = { checkout: { currency: "usd" }, products: [] };
        expect(firmToWire(firm).checkout.currency).toBe("USD");
        expect(firmFromWire(firm).checkout.currency).toBe("USD");
    });
});
