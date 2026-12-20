// The core and the MT5 bridge (apps/mt5-bridge-py) on FakeMt5, end to end:
// signed webhooks out, Ingest in, a breach close that fails once and is retried.
import type { ChildProcess } from "node:child_process";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { join } from "node:path";
import { putFirm } from "@propfirmcore/test-utils/firm-fixture";
import { afterAll, beforeAll, expect, it as test } from "vitest";

const apiUrl = `http://localhost:${process.env.TEST_API_PORT ?? 3000}`;
const base = `${apiUrl}/v1`;
const root = join(process.cwd(), "../..");
const DEAL_ID = /^mt5:mt5:deal:/u;

// Setup steps throw: assertions belong inside the test.
async function ok(what: string, res: Response): Promise<Response> {
    if (!res.ok) {
        throw new Error(`${what}: ${res.status} ${await res.clone().text()}`);
    }
    return res;
}

function cookie(res: Response): string {
    return res.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; ");
}

function call(
    method: string,
    path: string,
    session: string,
    body?: unknown
): Promise<Response> {
    return fetch(`${base}${path}`, {
        method,
        headers: {
            origin: apiUrl,
            "idempotency-key": crypto.randomUUID(),
            "content-type": "application/json",
            cookie: session,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
}

async function signIn(email: string, password: string): Promise<string> {
    const res = await call("POST", "/auth/sign-in/email", "", {
        email,
        password,
    });
    await ok("sign in", res);
    return cookie(res);
}

function freePort(): Promise<number> {
    return new Promise((resolve) => {
        const srv = createServer();
        srv.listen(0, () => {
            const address = srv.address();
            const port =
                typeof address === "object" && address ? address.port : 0;
            srv.close(() => resolve(port));
        });
    });
}

async function until<T>(
    what: string,
    fn: () => Promise<T | undefined>,
    ms = 30_000
): Promise<T> {
    const end = Date.now() + ms;
    while (Date.now() < end) {
        // biome-ignore lint/performance/noAwaitInLoops: polling
        const v = await fn().catch(() => undefined);
        if (v !== undefined) {
            return v;
        }
        await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error(`timed out waiting for ${what}`);
}

interface DevState {
    users: {
        login: number;
        accountId: string;
        balance: string;
        tradeDisabled: boolean;
        positions: { ticket: number; volume: number }[];
    }[];
}

let bridge: ChildProcess | undefined;
let bridgeUrl = "";
let admin = "";
let productId = "";
let brokerId = "";
const dev = async (path: string, body?: unknown) => {
    const res = await fetch(`${bridgeUrl}/dev/${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) {
        throw new Error(`dev ${path}: ${res.status}`);
    }
    return res.json();
};

beforeAll(async () => {
    admin = await signIn("admin@example.com", "changeme");
    const port = await freePort();
    bridgeUrl = `http://127.0.0.1:${port}`;

    // A webhook Broker at the bridge, and a product on it whose maxLot closes the trade.
    interface Live {
        brands: { id: string }[];
        brokers: { id?: string; name: string }[];
        products: { id?: string; name: string }[];
    }
    const live = (await (await call("GET", "/firm", admin)).json()) as Live;
    const name = `MT5 ${crypto.randomUUID().slice(0, 8)}`;
    const withBroker = await putFirm(`${base}/firm`, {
        method: "PUT",
        headers: {
            origin: apiUrl,
            "content-type": "application/json",
            cookie: admin,
        },
        body: JSON.stringify({
            ...live,
            brokers: [
                ...live.brokers,
                { name, bridge: { provider: "webhook", url: `${bridgeUrl}/` } },
            ],
        }),
    });
    await ok("add broker", withBroker);
    const afterBroker = (await withBroker.json()) as Live;
    brokerId = afterBroker.brokers.find((b) => b.name === name)?.id ?? "";
    const withProduct = await putFirm(`${base}/firm`, {
        method: "PUT",
        headers: {
            origin: apiUrl,
            "content-type": "application/json",
            cookie: admin,
        },
        body: JSON.stringify({
            ...afterBroker,
            products: [
                ...afterBroker.products,
                {
                    name,
                    brandId: afterBroker.brands[0]?.id,
                    brokers: [brokerId],
                    phases: [
                        {
                            name: "eval",
                            kind: "eval",
                            balance: 5_000_000,
                            fee: 0,
                            ruleset: {
                                profitTarget: 0.5,
                                maxDrawdown: 0.5,
                                dailyDrawdown: 0.5,
                                minTradingDays: 0,
                                maxLot: {
                                    qty: 1,
                                    onBreach: "warn",
                                    closeTrade: true,
                                },
                            },
                        },
                    ],
                },
            ],
        }),
    });
    await ok("add product", withProduct);
    productId =
        ((await withProduct.json()) as Live).products.find(
            (p) => p.name === name
        )?.id ?? "";

    await ok(
        "set bridge key",
        await call("PUT", `/brokers/${brokerId}/bridge-key`, admin, {
            bridgeKey: "bk-e2e",
        })
    );
    const rotated = await call(
        "POST",
        `/brokers/${brokerId}/rotate-ingest-key`,
        admin
    );
    const { ingestKey } = (await rotated.json()) as { ingestKey: string };

    bridge = spawn("uv", ["run", "--package", "mt5-bridge", "mt5-bridge"], {
        cwd: root,
        stdio: "inherit",
        env: {
            ...process.env,
            CORE_URL: apiUrl,
            INGEST_KEY: ingestKey,
            BRIDGE_KEY: "bk-e2e",
            FIRM_CURRENCY: "USD",
            MT5_CLIENT: "fake",
            MT5_GROUP: "demo\\prop",
            PORT: String(port),
            SNAPSHOT_INTERVAL_S: "0.5",
        },
    });
    await until("bridge health", async () =>
        (await fetch(`${bridgeUrl}/health`)).ok ? true : undefined
    );
}, 120_000);

afterAll(() => {
    bridge?.kill();
});

test("provisions on MT5, feeds trades back and retries a failed breach close", async () => {
    const email = `mt5-${Date.now()}@example.com`;
    const signup = await call("POST", "/auth/sign-up/email", "", {
        name: "Trader",
        email,
        password: "password12",
    });
    const trader = cookie(signup);
    const buy = await call("POST", `/products/${productId}/buy`, trader, {
        brokerId,
    });
    expect(buy.ok, await buy.clone().text()).toBe(true);
    const { payment } = (await buy.json()) as { payment: { id: string } };
    const done = await call("POST", `/payments/${payment.id}/complete`, admin);
    expect(done.ok, await done.clone().text()).toBe(true);
    const { tradingAccount } = (await done.json()) as {
        tradingAccount: { id: string; brokerLogin: string };
    };

    // Provisioned: one MT5 user carries the account id, with its starting balance.
    const state = (await dev("state")) as DevState;
    const user = state.users.find((u) => u.accountId === tradingAccount.id);
    expect(String(user?.login)).toBe(tradingAccount.brokerLogin);
    expect(user?.balance).toBe("50000.00");

    // A trade over maxLot; the first close attempt fails on MT5.
    await dev("fail", { op: "close_position", times: 1 });
    await dev("positions", { accountId: tradingAccount.id, volume: 2 });

    // The breach closes it on MT5 once the core's outbox retries.
    await until(
        "the position closed on MT5",
        async () => {
            const s = (await dev("state")) as DevState;
            const u = s.users.find((x) => x.accountId === tradingAccount.id);
            return u && u.positions.length === 0 ? true : undefined;
        },
        45_000
    );

    // The core saw the open and the close as fills from MT5 deals.
    const listed = await until("both fills in the core", async () => {
        const res = await call(
            "GET",
            `/trading-accounts/${tradingAccount.id}/fills`,
            admin
        );
        const page = (await res.json()) as { data: { externalId: string }[] };
        return page.data.length >= 2 ? page.data : undefined;
    });
    for (const f of listed) {
        expect(f.externalId).toMatch(DEAL_ID);
    }
}, 90_000);
