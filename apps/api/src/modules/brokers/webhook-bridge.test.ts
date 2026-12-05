import type { TradingAccount } from "@propfirmcore/contracts/trading-accounts";
import { Webhook } from "standardwebhooks";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createWebhookBridge } from "./webhook-bridge.ts";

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

type Call = [string, RequestInit];
const sent = (fetchMock: ReturnType<typeof vi.fn>, i = 0) => {
    const [url, init] = fetchMock.mock.calls[i] as Call;
    return {
        url,
        headers: init.headers as Record<string, string>,
        raw: init.body as string,
        body: JSON.parse(init.body as string),
    };
};
const ok = () => vi.fn().mockResolvedValue(new Response(null, { status: 204 }));

describe("webhookBridge", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    it("withdraw sends a signed Standard Webhook in minor units, then debits", async () => {
        const fetchMock = ok();
        vi.stubGlobal("fetch", fetchMock);
        const bridge = createWebhookBridge(
            "https://bridge.example/hook",
            "secret",
            "usd",
        );
        const down = await bridge.withdraw(account, 2400);
        expect(down.equity).toBe(50_600);
        const call = sent(fetchMock);
        expect(call.url).toBe("https://bridge.example/hook");
        expect(call.body).toMatchObject({
            type: "account.withdraw",
            timestamp: expect.any(String),
            data: { accountId: "a1", amount: 240_000, currency: "USD" },
        });
        expect(call.headers.Authorization).toBeUndefined();
        // The bridge verifies with the same key.
        expect(
            new Webhook("secret", { format: "raw" }).verify(
                call.raw,
                call.headers,
            ),
        ).toMatchObject({ type: "account.withdraw" });
    });

    it("deposit restores equity; no key means no signature", async () => {
        const fetchMock = ok();
        vi.stubGlobal("fetch", fetchMock);
        const bridge = createWebhookBridge("https://bridge.example/hook");
        const down = await bridge.withdraw(account, 2400);
        const up = await bridge.deposit(down, 2400);
        expect(up.equity).toBe(53_000);
        expect(up.dailyStartEquity).toBe(53_000);
        const call = sent(fetchMock, 1);
        expect(call.body).toMatchObject({
            type: "account.deposit",
            data: { accountId: "a1", amount: 240_000, currency: "USD" },
        });
        expect(call.headers["webhook-id"]).toMatch(/^msg_/);
        expect(call.headers["webhook-signature"]).toBeUndefined();
    });

    it("freeze, unfreeze and close send their events", async () => {
        const fetchMock = ok();
        vi.stubGlobal("fetch", fetchMock);
        const bridge = createWebhookBridge("https://bridge.example/hook", "k");
        await bridge.freeze(account);
        await bridge.unfreeze(account);
        await bridge.closePosition(account, "p1");
        expect(account.equity).toBe(53_000);
        expect([0, 1, 2].map((i) => sent(fetchMock, i).body)).toMatchObject([
            { type: "account.freeze", data: { accountId: "a1" } },
            { type: "account.unfreeze", data: { accountId: "a1" } },
            {
                type: "position.close",
                data: { accountId: "a1", positionId: "p1" },
            },
        ]);
    });

    it("retries a 5xx with the same webhook-id, then fails without debiting", async () => {
        vi.useFakeTimers();
        const fetchMock = vi
            .fn()
            .mockImplementation(
                async () => new Response(null, { status: 500 }),
            );
        vi.stubGlobal("fetch", fetchMock);
        const bridge = createWebhookBridge("https://bridge.example/hook");
        const out = bridge.withdraw(account, 2400);
        const failed = expect(out).rejects.toThrow("bridge 500");
        await vi.runAllTimersAsync();
        await failed;
        expect(fetchMock).toHaveBeenCalledTimes(3);
        const ids = [0, 1, 2].map(
            (i) => sent(fetchMock, i).headers["webhook-id"],
        );
        expect(new Set(ids).size).toBe(1);
    });

    it("does not retry a 4xx", async () => {
        const fetchMock = vi
            .fn()
            .mockResolvedValue(new Response(null, { status: 400 }));
        vi.stubGlobal("fetch", fetchMock);
        const bridge = createWebhookBridge("https://bridge.example/hook");
        await expect(bridge.withdraw(account, 2400)).rejects.toThrow(
            "bridge 400",
        );
        expect(fetchMock).toHaveBeenCalledOnce();
    });

    it("a network failure that recovers succeeds", async () => {
        vi.useFakeTimers();
        const fetchMock = vi
            .fn()
            .mockRejectedValueOnce(new Error("offline"))
            .mockResolvedValue(new Response(null, { status: 204 }));
        vi.stubGlobal("fetch", fetchMock);
        const bridge = createWebhookBridge("https://bridge.example/hook");
        const out = bridge.freeze(account);
        await vi.runAllTimersAsync();
        await expect(out).resolves.toBeUndefined();
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("provision sends minor units and returns the login", async () => {
        const fetchMock = vi
            .fn()
            .mockResolvedValue(Response.json({ login: "mt5", password: "pw" }));
        vi.stubGlobal("fetch", fetchMock);
        const bridge = createWebhookBridge("https://bridge.example/hook");
        await expect(bridge.provision(account, 50_000)).resolves.toEqual({
            login: "mt5",
            password: "pw",
        });
        expect(sent(fetchMock).body).toMatchObject({
            type: "account.provision",
            data: { accountId: "a1", balance: 5_000_000, currency: "USD" },
        });
    });

    it("provision rejects a bad body", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn().mockResolvedValue(new Response("{}", { status: 200 })),
        );
        const bridge = createWebhookBridge("https://bridge.example/hook");
        await expect(bridge.provision(account, 50_000)).rejects.toThrow(
            "bridge bad provision",
        );
    });
});
