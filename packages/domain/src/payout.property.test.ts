import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { applyPayout, availablePayout } from "./payout.ts";
import type { Payout, TradingAccount } from "./schemas.ts";

type Step = "request" | "approve" | "reject" | "pay";

const account: TradingAccount = {
    id: "a1",
    userId: "u1",
    productId: "p",
    phaseIndex: 1,
    status: "active",
    startBalance: 50_000,
    equity: 50_000,
    balance: 50_000,
    peakEquity: 50_000,
    dailyStartEquity: 50_000,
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
    brokerPassword: "x",
};

/**
 * Plays request, approve, reject and pay as the services do: request and
 * approve check `available`, approve withdraws, reject after approve
 * deposits back. No trading in between, so profit is fixed.
 */
function play(profit: number, split: number, steps: [Step, number][]) {
    let acc = { ...account, equity: account.startBalance + profit };
    const payouts: Payout[] = [];
    for (const [step, n] of steps) {
        const pick = (status: Payout["status"]) => {
            const of = payouts.filter((x) => x.status === status);
            return of[n % Math.max(1, of.length)];
        };
        if (step === "request") {
            const amount = Math.max(
                1,
                Math.floor(
                    (availablePayout(acc, split, payouts) * ((n % 4) + 1)) / 4
                )
            );
            if (amount <= availablePayout(acc, split, payouts)) {
                payouts.push({
                    id: `p${payouts.length}`,
                    userId: "u1",
                    tradingAccountId: "a1",
                    amount,
                    currency: "USD",
                    status: "pending",
                    reason: null,
                    createdAt: new Date(0),
                });
            }
        }
        const rejectFrom = n % 2 ? "approved" : "pending";
        const from = {
            request: "pending",
            approve: "pending",
            reject: rejectFrom,
            pay: "approved",
        } as const;
        const p = pick(from[step]);
        if (
            step === "approve" &&
            p &&
            p.amount <= availablePayout(acc, split, payouts, p.id)
        ) {
            acc = applyPayout(acc, p.amount);
            p.status = "approved";
        }
        if (step === "reject" && p) {
            if (p.status === "approved") {
                acc = applyPayout(acc, -p.amount);
            }
            p.status = "rejected";
        }
        if (step === "pay" && p) {
            p.status = "paid";
        }
    }
    return { acc, payouts };
}

const stepLists = fc.array(
    fc.tuple(
        fc.constantFrom<Step>("request", "approve", "reject", "pay"),
        fc.nat(7)
    ),
    { maxLength: 25 }
);
const profits = fc.integer({ min: -2000, max: 10_000 });
const splits = fc.constantFrom(0.5, 0.8, 0.9, 1);

describe("payout maths", () => {
    it("the trader never takes more than their split of the profit", () => {
        fc.assert(
            fc.property(profits, splits, stepLists, (pr, s, st) => {
                const { payouts } = play(pr, s, st);
                const taken = payouts
                    .filter(
                        (p) => p.status === "approved" || p.status === "paid"
                    )
                    .reduce((n, p) => n + p.amount, 0);
                expect(taken).toBeLessThanOrEqual(Math.max(0, pr) * s + 1e-6);
            }),
            {
                numRuns: 1000,
                examples: [
                    [
                        5000,
                        0.8,
                        [
                            ["request", 3],
                            ["approve", 0],
                            ["pay", 0],
                            ["request", 3],
                            ["approve", 0],
                        ],
                    ],
                ],
            }
        );
    });

    it("marking paid does not change what is available", () => {
        fc.assert(
            fc.property(profits, splits, stepLists, (pr, s, st) => {
                const { acc, payouts } = play(pr, s, st);
                const before = availablePayout(acc, s, payouts);
                const paid = payouts.map((p) =>
                    p.status === "approved"
                        ? { ...p, status: "paid" as const }
                        : p
                );
                expect(availablePayout(acc, s, paid)).toBeCloseTo(before, 6);
            })
        );
    });

    it("available is never negative", () => {
        fc.assert(
            fc.property(profits, splits, stepLists, (pr, s, st) => {
                const { acc, payouts } = play(pr, s, st);
                expect(availablePayout(acc, s, payouts)).toBeGreaterThanOrEqual(
                    0
                );
            })
        );
    });

    it("withdraw then deposit restores the book", () => {
        fc.assert(
            fc.property(fc.integer({ min: 1, max: 1_000_000 }), (x) => {
                const back = applyPayout(applyPayout(account, x), -x);
                expect(back).toEqual(account);
            })
        );
    });
});
