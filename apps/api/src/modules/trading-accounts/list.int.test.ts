import { expect, it as test } from "vitest";

const currencyCode = /^[A-Z]{3}$/u;

const base = `http://localhost:${process.env.TEST_API_PORT ?? 3000}/v1`;

function cookie(res: Response): string {
    return res.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; ");
}

function post(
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

test("lists trading accounts with page and q", async () => {
    const email = `l${Date.now()}@example.com`;
    const signup = await post("/auth/sign-up/email", {
        name: "Trader",
        email,
        password: "password12",
    });
    expect(signup.ok).toBe(true);
    const trader = { cookie: cookie(signup) };

    const buy = await post(
        "/products/50k/buy",
        { brokerId: "loopback" },
        {
            cookie: trader.cookie,
        }
    );
    expect(buy.ok).toBe(true);
    const bought = (await buy.json()) as { payment: { id: string } };

    const signin = await post("/auth/sign-in/email", {
        email: "admin@example.com",
        password: "changeme",
    });
    expect(signin.ok).toBe(true);
    const admin = { cookie: cookie(signin) };

    const done = await post(
        `/payments/${bought.payment.id}/complete`,
        undefined,
        { cookie: admin.cookie }
    );
    expect(done.ok).toBe(true);
    const { tradingAccount } = (await done.json()) as {
        tradingAccount: { id: string };
    };

    const page = await fetch(`${base}/trading-accounts?page=1&pageSize=1`, {
        headers: { cookie: trader.cookie },
    });
    expect(page.ok).toBe(true);
    const paged = (await page.json()) as {
        data: { id: string }[];
        total: number;
    };
    expect(paged.data).toHaveLength(1);
    expect(paged.total).toBeGreaterThanOrEqual(1);

    const q = await fetch(
        `${base}/trading-accounts?q=${encodeURIComponent(tradingAccount.id)}`,
        { headers: { cookie: trader.cookie } }
    );
    expect(q.ok).toBe(true);
    const found = (await q.json()) as {
        data: { id: string }[];
        total: number;
    };
    expect(found.total).toBe(1);
    expect(found.data[0]?.id).toBe(tradingAccount.id);

    const active = await fetch(`${base}/trading-accounts?status=active`, {
        headers: { cookie: trader.cookie },
    });
    expect(active.ok).toBe(true);
    const activeList = (await active.json()) as {
        data: { id: string; status: string }[];
    };
    expect(activeList.data.some((a) => a.id === tradingAccount.id)).toBe(true);

    const failed = await fetch(`${base}/trading-accounts?status=failed`, {
        headers: { cookie: trader.cookie },
    });
    expect(failed.ok).toBe(true);
    const failedList = (await failed.json()) as {
        data: { id: string }[];
    };
    expect(failedList.data.some((a) => a.id === tradingAccount.id)).toBe(false);

    // Another trader may not see it: 404, not 403, so the id does not leak.
    const other = await post("/auth/sign-up/email", {
        name: "Other",
        email: `o${Date.now()}@example.com`,
        password: "password12",
    });
    expect(other.ok).toBe(true);
    const paths = ["", "/fills", "/snapshots", "/breaches", "/payouts"];
    const statuses = await Promise.all(
        paths.map(
            async (path) =>
                [
                    path,
                    (
                        await fetch(
                            `${base}/trading-accounts/${tradingAccount.id}${path}`,
                            { headers: { cookie: cookie(other) } }
                        )
                    ).status,
                ] as const
        )
    );
    expect(statuses).toEqual(paths.map((path) => [path, 404]));
    const payment = await fetch(`${base}/payments/${bought.payment.id}`, {
        headers: { cookie: cookie(other) },
    });
    expect(payment.status).toBe(404);

    // The trader's own cursor list; another trader gets 404.
    const me = (await (
        await fetch(`${base}/auth/me`, { headers: { cookie: trader.cookie } })
    ).json()) as { id: string };
    const own = await fetch(`${base}/users/${me.id}/trading-accounts?limit=1`, {
        headers: { cookie: trader.cookie },
    });
    expect(own.status).toBe(200);
    const ownPage = (await own.json()) as {
        data: { id: string; currency: string }[];
        nextCursor: string | null;
    };
    expect(ownPage.data.map((a) => a.id)).toEqual([tradingAccount.id]);
    expect(ownPage.data[0]?.currency).toMatch(currencyCode);
    expect(ownPage.nextCursor).toBeNull();
    const theirs = await fetch(`${base}/users/${me.id}/trading-accounts`, {
        headers: { cookie: cookie(other) },
    });
    expect(theirs.status).toBe(404);
});
