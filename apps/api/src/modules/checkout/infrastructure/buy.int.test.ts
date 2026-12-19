import { isCuid } from "@paralleldrive/cuid2";
import { expect, it as test } from "vitest";

const base = `http://localhost:${process.env.TEST_API_PORT ?? 3000}/v1`;

function cookie(res: Response): string {
    return res.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; ");
}

async function post(
    path: string,
    body?: unknown,
    headers: Record<string, string> = {}
): Promise<Response> {
    return fetch(`${base}${path}`, {
        method: "POST",
        headers: {
            origin: new URL(base).origin,
            "idempotency-key": crypto.randomUUID(),
            ...(body === undefined
                ? {}
                : { "content-type": "application/json" }),
            ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
}

test("buy requires brokerId and provisions on fee 0", async () => {
    const email = `b${Date.now()}@example.com`;
    const signup = await post("/auth/sign-up/email", {
        name: "Trader",
        email,
        password: "password12",
    });
    expect(signup.ok).toBe(true);
    const trader = { cookie: cookie(signup) };

    const missing = await post("/products/50k/buy", undefined, {
        cookie: trader.cookie,
    });
    expect(missing.status).toBe(422);

    const bad = await post(
        "/products/50k/buy",
        { brokerId: "nope" },
        { cookie: trader.cookie }
    );
    expect(bad.status).toBe(422);

    const buy = await post(
        "/products/load/buy",
        { brokerId: "loopback" },
        { cookie: trader.cookie }
    );
    expect(buy.ok).toBe(true);
    const bought = (await buy.json()) as {
        tradingAccount: {
            id: string;
            brokerId: string;
            brokerLogin: string;
            brokerPassword: string;
        };
    };
    expect(bought.tradingAccount.brokerId).toBe("loopback");
    expect(bought.tradingAccount.brokerLogin).toBe(bought.tradingAccount.id);
    expect(bought.tradingAccount.brokerPassword).toBe("loopback");
});

test("new users and trading accounts get CUID2 ids", async () => {
    const signup = await post("/auth/sign-up/email", {
        name: "Trader",
        email: `c${Date.now()}@example.com`,
        password: "password12",
    });
    expect(signup.ok).toBe(true);
    const { user } = (await signup.json()) as { user: { id: string } };
    expect(isCuid(user.id)).toBe(true);

    const buy = await post(
        "/products/load/buy",
        { brokerId: "loopback" },
        { cookie: cookie(signup) }
    );
    expect(buy.ok).toBe(true);
    const { tradingAccount } = (await buy.json()) as {
        tradingAccount: { id: string };
    };
    expect(isCuid(tradingAccount.id)).toBe(true);
});
