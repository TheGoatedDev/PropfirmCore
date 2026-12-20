import { describe, expect, it } from "vitest";
import {
    applyPayout,
    availablePayout,
    fillsFrozen,
    reservedAmount,
} from "./payout.ts";
import type { TradingAccount } from "./schemas.ts";

const account: TradingAccount = {
    id: "a1",
    userId: "u1",
    productId: "50k",
    phaseIndex: 1,
    status: "active",
    startBalance: 50_000,
    equity: 53_000,
    balance: 53_000,
    peakEquity: 53_000,
    dailyStartEquity: 53_000,
    tradingDayKey: "2026-01-15",
    tradingDays: [],
    dailyPnls: [],
    ruleset: {
        profitTarget: 0,
        maxDrawdown: 1,
        dailyDrawdown: 1,
        minTradingDays: 0,
    },
    brokerId: "loopback",
    brokerLogin: "a1",
    brokerPassword: "loopback",
};

describe("availablePayout", () => {
    it("is profit times split minus pending", () => {
        expect(availablePayout(account, 0.8, [])).toBe(2400);
        expect(
            availablePayout(account, 0.8, [
                { id: "1", status: "pending", amount: 400 },
            ])
        ).toBe(2000);
    });

    it("adds withdrawn payouts back before taking the split", () => {
        // 3000 profit, 2400 already withdrawn: nothing left for the trader.
        const after = { ...account, equity: 50_600 };
        const paid = [{ id: "1", status: "paid" as const, amount: 2400 }];
        expect(availablePayout(after, 0.8, paid)).toBe(0);
    });

    it("counts a sending payout as withdrawn, like approved and paid", () => {
        const after = { ...account, equity: 50_600 };
        const sending = [{ id: "1", status: "sending" as const, amount: 2400 }];
        expect(availablePayout(after, 0.8, sending)).toBe(0);
    });

    it("floors at zero", () => {
        expect(availablePayout({ ...account, equity: 49_000 }, 0.8, [])).toBe(
            0
        );
    });
});

describe("reservedAmount", () => {
    it("sums pending only", () => {
        expect(
            reservedAmount([
                {
                    id: "1",
                    status: "pending",
                    amount: 100,
                },
                {
                    id: "2",
                    status: "approved",
                    amount: 50,
                },
                {
                    id: "3",
                    status: "paid",
                    amount: 999,
                },
                {
                    id: "4",
                    status: "rejected",
                    amount: 999,
                },
            ])
        ).toBe(100);
    });

    it("can skip one id", () => {
        expect(
            reservedAmount(
                [
                    { id: "1", status: "pending", amount: 100 },
                    { id: "2", status: "pending", amount: 50 },
                ],
                "1"
            )
        ).toBe(50);
    });
});

describe("fillsFrozen", () => {
    it("is true only for freezeUntilApproved while pending", () => {
        const pending = [{ id: "1", status: "pending" as const, amount: 1 }];
        expect(fillsFrozen("freezeUntilApproved", pending)).toBe(true);
        expect(
            fillsFrozen("freezeUntilApproved", [
                { id: "1", status: "approved", amount: 1 },
            ])
        ).toBe(false);
        expect(fillsFrozen("debitOnApprove", pending)).toBe(false);
        expect(fillsFrozen(undefined, pending)).toBe(false);
    });
});

describe("applyPayout", () => {
    it("debits equity balance and daily start, no status change", () => {
        const next = applyPayout(account, 2400);
        expect(next.equity).toBe(50_600);
        expect(next.balance).toBe(50_600);
        expect(next.dailyStartEquity).toBe(50_600);
        expect(next.startBalance).toBe(50_000);
        expect(next.status).toBe("active");
        expect(next.peakEquity).toBe(53_000);
    });

    it("negative amount credits", () => {
        const next = applyPayout(applyPayout(account, 2400), -2400);
        expect(next.equity).toBe(53_000);
        expect(next.dailyStartEquity).toBe(53_000);
    });
});
