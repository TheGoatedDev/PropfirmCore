import type { TradingAccount } from "@propfirmcore/contracts/trading-accounts";
import { Webhook } from "standardwebhooks";
import { describe, expect, it } from "vitest";
import type { MockBook } from "./book.ts";
import { handleBridge } from "./bridge.ts";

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
    brokerId: "mock",
    brokerLogin: "a1",
    brokerPassword: "mock",
};

function books(): Map<string, MockBook> {
    return new Map([
        ["a1", { account: { ...account }, frozen: false, seq: 0 }],
    ]);
}

/** A payload signed as the API signs it. */
function signed(event: object, key = "secret") {
    const now = new Date();
    const raw = JSON.stringify({ ...event, timestamp: now.toISOString() });
    return {
        raw,
        headers: {
            "webhook-id": "msg_1",
            "webhook-timestamp": String(Math.floor(now.getTime() / 1000)),
            "webhook-signature": new Webhook(key, { format: "raw" }).sign(
                "msg_1",
                now,
                raw
            ),
        },
    };
}

const freeze = (accountId: string) => ({
    type: "account.frozen",
    data: { accountId },
});

describe("handleBridge", () => {
    it("404 unknown account", () => {
        const { raw, headers } = signed(freeze("missing"));
        expect(handleBridge(books(), "secret", headers, raw).status).toBe(404);
    });

    it("401 when the signature is not the Bridge key's", () => {
        const { raw, headers } = signed(freeze("a1"), "nope");
        expect(handleBridge(books(), "secret", headers, raw).status).toBe(401);
    });

    it("204 freeze when the signature checks out", () => {
        const m = books();
        const { raw, headers } = signed(freeze("a1"));
        expect(handleBridge(m, "secret", headers, raw).status).toBe(204);
        expect(m.get("a1")?.frozen).toBe(true);
    });

    it("400 bad body", () => {
        expect(handleBridge(books(), undefined, {}, "{}").status).toBe(400);
    });

    it("withdraw takes minor units", () => {
        const m = books();
        const { raw, headers } = signed({
            type: "account.withdrawn",
            data: { accountId: "a1", amount: 240_000, currency: "USD" },
        });
        expect(handleBridge(m, "secret", headers, raw).status).toBe(204);
        expect(m.get("a1")?.account.equity).toBe(50_600);
    });

    it("a repeated webhook-id moves money once", () => {
        const m = books();
        const { raw, headers } = signed({
            type: "account.withdrawn",
            data: { accountId: "a1", amount: 240_000, currency: "USD" },
        });
        expect(handleBridge(m, "secret", headers, raw).status).toBe(204);
        expect(handleBridge(m, "secret", headers, raw).status).toBe(204);
        expect(m.get("a1")?.account.equity).toBe(50_600);
    });

    it("200 provision creates book", () => {
        const m = new Map();
        const { raw, headers } = signed({
            type: "account.provisioned",
            data: { accountId: "new", balance: 5_000_000, currency: "USD" },
        });
        const res = handleBridge(m, "secret", headers, raw);
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ login: "new", password: "mock" });
        expect(m.get("new")?.account.balance).toBe(50_000);
    });
});
