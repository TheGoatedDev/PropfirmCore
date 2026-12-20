import { context, SpanStatusCode, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import {
    InMemorySpanExporter,
    SimpleSpanProcessor,
    TracerProvider,
} from "@opentelemetry/sdk-trace";
import type { TradingAccount } from "@propfirmcore/contracts/trading-accounts";
import { Webhook } from "standardwebhooks";
import {
    afterAll,
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import {
    createWebhookBridge,
    disabledBridge,
} from "@/modules/brokers/infrastructure/webhook-bridge.ts";

const webhookIdPattern = /^msg_/u;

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

const target = { url: "https://bridge.example/hook", brokerId: "w" };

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
        const bridge = createWebhookBridge({
            ...target,
            keys: ["secret"],
            currency: "usd",
        });
        const down = await bridge.withdraw(account, 2400);
        expect(down.equity).toBe(50_600);
        const call = sent(fetchMock);
        expect(call.url).toBe("https://bridge.example/hook");
        expect(call.body).toMatchObject({
            type: "account.withdrawn",
            timestamp: expect.any(String),
            data: { accountId: "a1", amount: 240_000, currency: "USD" },
        });
        expect(call.headers.Authorization).toBeUndefined();
        // The bridge verifies with the same key.
        expect(
            new Webhook("secret", { format: "raw" }).verify(
                call.raw,
                call.headers
            )
        ).toMatchObject({ type: "account.withdrawn" });
    });

    it("deposit restores equity; no key means no signature", async () => {
        const fetchMock = ok();
        vi.stubGlobal("fetch", fetchMock);
        const bridge = createWebhookBridge(target);
        const down = await bridge.withdraw(account, 2400);
        const up = await bridge.deposit(down, 2400);
        expect(up.equity).toBe(53_000);
        expect(up.dailyStartEquity).toBe(53_000);
        const call = sent(fetchMock, 1);
        expect(call.body).toMatchObject({
            type: "account.deposited",
            data: { accountId: "a1", amount: 240_000, currency: "USD" },
        });
        expect(call.headers["webhook-id"]).toMatch(webhookIdPattern);
        expect(call.headers["webhook-signature"]).toBeUndefined();
    });

    it("freeze, unfreeze and close send their events", async () => {
        const fetchMock = ok();
        vi.stubGlobal("fetch", fetchMock);
        const bridge = createWebhookBridge({ ...target, keys: ["k"] });
        await bridge.freeze(account);
        await bridge.unfreeze(account);
        await bridge.closePosition(account, "p1");
        expect(account.equity).toBe(53_000);
        expect([0, 1, 2].map((i) => sent(fetchMock, i).body)).toMatchObject([
            { type: "account.frozen", data: { accountId: "a1" } },
            { type: "account.unfrozen", data: { accountId: "a1" } },
            {
                type: "position.closed",
                data: { accountId: "a1", positionId: "p1" },
            },
        ]);
    });

    it("retries a 5xx with the same webhook-id, then fails without debiting", async () => {
        vi.useFakeTimers();
        const fetchMock = vi
            .fn()
            .mockImplementation(
                async () => new Response(null, { status: 500 })
            );
        vi.stubGlobal("fetch", fetchMock);
        const bridge = createWebhookBridge(target);
        const out = bridge.withdraw(account, 2400);
        const failed = expect(out).rejects.toThrow("bridge 500");
        await vi.runAllTimersAsync();
        await failed;
        expect(fetchMock).toHaveBeenCalledTimes(3);
        const ids = [0, 1, 2].map(
            (i) => sent(fetchMock, i).headers["webhook-id"]
        );
        expect(new Set(ids).size).toBe(1);
    });

    it("does not retry a 4xx", async () => {
        const fetchMock = vi
            .fn()
            .mockResolvedValue(new Response(null, { status: 400 }));
        vi.stubGlobal("fetch", fetchMock);
        const bridge = createWebhookBridge(target);
        await expect(bridge.withdraw(account, 2400)).rejects.toThrow(
            "bridge 400"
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
        const bridge = createWebhookBridge(target);
        const out = bridge.freeze(account);
        await vi.runAllTimersAsync();
        await expect(out).resolves.toBeUndefined();
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("a money call sent again for the same operation keeps its webhook-id", async () => {
        const fetchMock = ok();
        vi.stubGlobal("fetch", fetchMock);
        const bridge = createWebhookBridge(target);
        // An admin approves, the bridge applies it, the answer is lost; the admin approves again.
        await bridge.withdraw(account, 10, "payout-p1-withdraw");
        await bridge.withdraw(account, 10, "payout-p1-withdraw");
        await bridge.deposit(account, 10, "payout-p1-deposit");
        expect(sent(fetchMock, 0).headers["webhook-id"]).toBe(
            "msg_payout-p1-withdraw"
        );
        expect(sent(fetchMock, 1).headers["webhook-id"]).toBe(
            sent(fetchMock, 0).headers["webhook-id"]
        );
        expect(sent(fetchMock, 2).headers["webhook-id"]).toBe(
            "msg_payout-p1-deposit"
        );
    });

    it("provision sends minor units and returns the login", async () => {
        const fetchMock = vi
            .fn()
            .mockResolvedValue(Response.json({ login: "mt5", password: "pw" }));
        vi.stubGlobal("fetch", fetchMock);
        const bridge = createWebhookBridge(target);
        await expect(bridge.provision(account, 50_000)).resolves.toEqual({
            login: "mt5",
            password: "pw",
        });
        expect(sent(fetchMock).body).toMatchObject({
            type: "account.provisioned",
            data: { accountId: "a1", balance: 5_000_000, currency: "USD" },
        });
    });

    it("provision succeeds when the global Response is another class", async () => {
        // @hono/node-server swaps the global Response; fetch still returns undici's.
        const reply = Response.json({ login: "mt5", password: "pw" });
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply));
        vi.stubGlobal("Response", class NodeServerResponse {});
        const bridge = createWebhookBridge(target);
        await expect(bridge.provision(account, 50_000)).resolves.toEqual({
            login: "mt5",
            password: "pw",
        });
    });

    it("provision rejects a bad body", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn().mockResolvedValue(new Response("{}", { status: 200 }))
        );
        const bridge = createWebhookBridge(target);
        await expect(bridge.provision(account, 50_000)).rejects.toThrow(
            "bridge bad provision"
        );
    });
});

describe("webhook delivery health and events", () => {
    const spans = new InMemorySpanExporter();
    const provider = new TracerProvider({
        spanProcessors: [new SimpleSpanProcessor({ exporter: spans })],
    });
    const attemptsOf = async () => {
        await provider.forceFlush();
        return spans
            .getFinishedSpans()
            .filter((s) => s.name.startsWith("webhook "))
            .sort(
                (a, b) =>
                    Number(a.attributes["app.webhook.attempt"]) -
                    Number(b.attributes["app.webhook.attempt"])
            );
    };
    const health = () => ({
        succeeded: vi.fn(async () => undefined),
        failed: vi.fn(async () => undefined),
    });

    beforeAll(() => {
        context.setGlobalContextManager(
            new AsyncLocalStorageContextManager().enable()
        );
        trace.setGlobalTracerProvider(provider);
    });
    beforeEach(() => spans.reset());
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });
    afterAll(() => {
        trace.disable();
        context.disable();
    });

    it("signs with both keys during a rotation overlap", async () => {
        const fetchMock = ok();
        vi.stubGlobal("fetch", fetchMock);
        await createWebhookBridge({ ...target, keys: ["new", "old"] }).freeze(
            account
        );
        const call = sent(fetchMock);
        expect(call.headers["webhook-signature"].split(" ")).toHaveLength(2);
        for (const key of ["new", "old"]) {
            expect(
                new Webhook(key, { format: "raw" }).verify(
                    call.raw,
                    call.headers
                )
            ).toMatchObject({ type: "account.frozen" });
        }
    });

    it("one event per attempt; the last failure reports to health", async () => {
        vi.useFakeTimers();
        vi.stubGlobal(
            "fetch",
            vi
                .fn()
                .mockImplementation(
                    async () => new Response(null, { status: 503 })
                )
        );
        const h = health();
        const out = createWebhookBridge({ ...target, health: h }).freeze(
            account
        );
        const failed = expect(out).rejects.toThrow("bridge 503");
        await vi.runAllTimersAsync();
        await failed;
        expect(h.failed).toHaveBeenCalledOnce();
        expect(h.succeeded).not.toHaveBeenCalled();

        const events = await attemptsOf();
        expect(events).toHaveLength(3);
        expect(new Set(events.map((e) => e.spanContext().traceId)).size).toBe(
            3
        );
        expect(events.map((e) => e.attributes)).toMatchObject([
            {
                "app.webhook.event_type": "account.frozen",
                "app.webhook.endpoint_id": "w",
                "app.webhook.attempt": 1,
                "app.webhook.response_status": 503,
                "app.webhook.will_retry": true,
            },
            { "app.webhook.attempt": 2, "app.webhook.will_retry": true },
            { "app.webhook.attempt": 3, "app.webhook.will_retry": false },
        ]);
        expect(events[0]?.attributes["app.webhook.id"]).toMatch(
            webhookIdPattern
        );
        expect(events[2]?.attributes["app.webhook.age_ms"]).toBeGreaterThan(0);
        expect(
            events.every((e) => e.status.code === SpanStatusCode.ERROR)
        ).toBe(true);
    });

    it("a success reports to health with one ok event", async () => {
        vi.stubGlobal("fetch", ok());
        const h = health();
        await createWebhookBridge({ ...target, health: h }).freeze(account);
        expect(h.succeeded).toHaveBeenCalledOnce();
        expect(h.failed).not.toHaveBeenCalled();
        const [only, ...rest] = await attemptsOf();
        expect(rest).toEqual([]);
        expect(only?.attributes).toMatchObject({
            "app.webhook.response_status": 204,
            "app.webhook.will_retry": false,
        });
        expect(only?.status.code).toBe(SpanStatusCode.UNSET);
    });

    it("a health error does not hide the bridge's answer", async () => {
        vi.stubGlobal("fetch", ok());
        const h = health();
        h.succeeded.mockRejectedValue(new Error("db down"));
        await expect(
            createWebhookBridge({ ...target, health: h }).freeze(account)
        ).resolves.toBeUndefined();
    });

    it("a disabled bridge refuses every call without a delivery", async () => {
        const fetchMock = ok();
        vi.stubGlobal("fetch", fetchMock);
        const bridge = disabledBridge("w");
        await expect(bridge.withdraw(account, 10)).rejects.toThrow(
            "bridge disabled"
        );
        await expect(bridge.provision(account, 10)).rejects.toThrow(
            "bridge disabled"
        );
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
