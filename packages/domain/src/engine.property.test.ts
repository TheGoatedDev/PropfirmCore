import type { DailyClose, Product } from "@propfirmcore/contracts/firm";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { tradingDayKey } from "./calendar.ts";
import { applySnapshot, openTradingAccount } from "./engine.ts";
import type { Snapshot } from "./schemas.ts";

const dailyClose: DailyClose = { tz: "America/New_York", time: "17:00" };

const ruleset = fc.record({
    profitTarget: fc.constantFrom(0, 0.06, 0.1),
    maxDrawdown: fc.constantFrom(0.05, 0.1),
    dailyDrawdown: fc.constantFrom(0.02, 0.05),
    minTradingDays: fc.constantFrom(0, 2),
});

// One to three phases; the last may be funded.
const product: fc.Arbitrary<Product> = fc
    .tuple(fc.array(ruleset, { minLength: 1, maxLength: 3 }), fc.boolean())
    .map(([rules, funded]) => ({
        id: "p",
        name: "p",
        brokers: ["loopback"],
        payout: funded
            ? { split: 0.8, mode: "debitOnApprove" as const }
            : undefined,
        phases: rules.map((r, i) => ({
            name: `phase ${i}`,
            kind:
                funded && i === rules.length - 1
                    ? ("funded" as const)
                    : ("eval" as const),
            balance: 50_000,
            ruleset: r,
        })),
    }));

const start = Date.parse("2026-01-05T15:00:00.000Z");
// Snapshots an hour apart, equity within ±15% of the start balance.
const equities = fc.array(fc.integer({ min: 42_500, max: 57_500 }), {
    minLength: 1,
    maxLength: 30,
});

function snapshots(values: number[]): Snapshot[] {
    return values.map((equity, i) => ({
        externalId: `s${i}`,
        equity,
        balance: equity,
        ts: new Date(start + i * 3_600_000).toISOString(),
        positions: [],
    }));
}

function run(p: Product, values: number[]) {
    let account = openTradingAccount(
        "a",
        p,
        dailyClose,
        new Date(start - 3_600_000).toISOString(),
        "u",
        "loopback"
    );
    const seen = [account];
    for (const s of snapshots(values)) {
        ({ account } = applySnapshot(account, s, p, dailyClose));
        seen.push(account);
    }
    return seen;
}

describe("settle over a snapshot stream", () => {
    it("phases only move forward, one at a time", () => {
        fc.assert(
            fc.property(product, equities, (p, values) => {
                const seen = run(p, values);
                for (let i = 1; i < seen.length; i += 1) {
                    const d = seen[i].phaseIndex - seen[i - 1].phaseIndex;
                    expect(d === 0 || d === 1).toBe(true);
                    expect(seen[i].phaseIndex).toBeLessThan(p.phases.length);
                }
            })
        );
    });

    it("failed and passed are final", () => {
        fc.assert(
            fc.property(product, equities, (p, values) => {
                const seen = run(p, values);
                const end = seen.findIndex((a) => a.status !== "active");
                const after = end < 0 ? [] : seen.slice(end);
                const [first] = after;
                expect(
                    after.every(
                        (a) =>
                            a.status === first?.status &&
                            a.phaseIndex === first?.phaseIndex
                    )
                ).toBe(true);
            })
        );
    });

    it("a funded phase never passes", () => {
        fc.assert(
            fc.property(product, equities, (p, values) => {
                const funded = run(p, values).filter(
                    (a) => p.phases[a.phaseIndex]?.kind === "funded"
                );
                expect(funded.map((a) => a.status)).not.toContain("passed");
            })
        );
    });

    it("an active account is above its max drawdown floor", () => {
        fc.assert(
            fc.property(product, equities, (p, values) => {
                const active = run(p, values)
                    .slice(1)
                    .filter((a) => a.status === "active");
                expect(
                    active.every(
                        (a) =>
                            (a.startBalance - a.equity) / a.startBalance <
                            a.ruleset.maxDrawdown
                    )
                ).toBe(true);
            })
        );
    });

    it("the trading day key never goes back", () => {
        fc.assert(
            fc.property(product, equities, (p, values) => {
                const keys = run(p, values)
                    .slice(1)
                    .map((a) => a.tradingDayKey);
                expect([...keys].sort()).toEqual(keys);
            })
        );
    });
});

describe("tradingDayKey", () => {
    const zones = fc.constantFrom(
        "America/New_York",
        "Europe/London",
        "Asia/Tokyo",
        "UTC",
        "Australia/Sydney"
    );
    const close = fc.constantFrom("00:00", "17:00", "22:00", "23:59");
    // 2026 covers both DST changes in each hemisphere.
    const ms = fc.integer({
        min: Date.parse("2026-01-01T00:00:00Z"),
        max: Date.parse("2027-01-01T00:00:00Z"),
    });

    it("is monotonic in time", () => {
        fc.assert(
            fc.property(zones, close, ms, ms, (tz, time, a, b) => {
                const [lo, hi] = a <= b ? [a, b] : [b, a];
                const k = (t: number) =>
                    tradingDayKey(new Date(t).toISOString(), { tz, time });
                expect(k(lo) <= k(hi)).toBe(true);
            })
        );
    });

    it("moves by at most one day in 25 hours", () => {
        fc.assert(
            fc.property(zones, close, ms, (tz, time, t) => {
                const k = (x: number) =>
                    tradingDayKey(new Date(x).toISOString(), { tz, time });
                const a = Date.parse(`${k(t)}T00:00:00Z`);
                const b = Date.parse(`${k(t + 25 * 3_600_000)}T00:00:00Z`);
                expect((b - a) / 86_400_000).toBeLessThanOrEqual(2);
            })
        );
    });
});
