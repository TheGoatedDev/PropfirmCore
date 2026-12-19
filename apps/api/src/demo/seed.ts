/**
 * Demo data for the public demo, made through the running API (HTTP) so
 * checkout, settle and payouts follow the real rules. Times are relative to
 * `now`, so "days traded" reads right on any day.
 */

export const demoTrader = {
    email: "demo@example.com",
    password: "demo-trader",
};

interface Admin {
    email: string;
    password: string;
}

export async function seedDemo(opts: {
    base: string;
    origin: string;
    admin: Admin;
    now?: Date;
}) {
    const { base, origin } = opts;
    const now = opts.now ?? new Date();

    async function call(
        method: string,
        path: string,
        body?: unknown,
        headers: Record<string, string> = {}
    ): Promise<Response> {
        const res = await fetch(`${base}${path}`, {
            method,
            headers: {
                origin,
                "idempotency-key": crypto.randomUUID(),
                ...(body === undefined
                    ? {}
                    : { "content-type": "application/json" }),
                ...headers,
            },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        if (!res.ok) {
            throw new Error(
                `${method} ${path}: ${res.status} ${await res.text()}`
            );
        }
        return res;
    }
    const json = async <T>(res: Promise<Response>) =>
        (await res).json() as Promise<T>;
    const cookieOf = (res: Response) =>
        res.headers
            .getSetCookie()
            .map((c) => c.split(";")[0])
            .join("; ");

    const admin = cookieOf(
        await call("POST", "/auth/sign-in/email", opts.admin)
    );
    const as = (cookie: string) => ({ cookie });

    // The example config ships ingest key "dev"; a public demo must not.
    const { ingestKey } = await json<{ ingestKey: string }>(
        call(
            "POST",
            "/brokers/loopback/rotate-ingest-key",
            undefined,
            as(admin)
        )
    );
    const ingest = { authorization: `Bearer ${ingestKey}` };

    // A product with a weekend rule, for the account with a warning.
    const firmRes = await call("GET", "/firm", undefined, as(admin));
    const firm = (await firmRes.json()) as {
        products: { id?: string; name: string }[];
    };
    const weekendName = "25k weekend hold";
    const updated = await json<typeof firm>(
        call(
            "PUT",
            "/firm",
            {
                ...firm,
                products: [
                    ...firm.products,
                    {
                        name: weekendName,
                        brandId: "main",
                        brokers: ["loopback"],
                        phases: [
                            {
                                name: "eval",
                                kind: "eval",
                                balance: 2_500_000,
                                fee: 4900,
                                ruleset: {
                                    profitTarget: 0.08,
                                    maxDrawdown: 0.06,
                                    dailyDrawdown: 0.03,
                                    minTradingDays: 3,
                                    maxWarnings: 3,
                                    weekend: { onBreach: "warn" },
                                },
                            },
                        ],
                    },
                ],
            },
            { ...as(admin), "if-match": firmRes.headers.get("etag") ?? "" }
        )
    );
    const weekendProduct = updated.products.find(
        (p) => p.name === weekendName
    )?.id;
    if (!weekendProduct) {
        throw new Error("weekend product missing after PUT");
    }

    async function trader(name: string, email: string, password: string) {
        return cookieOf(
            await call("POST", "/auth/sign-up/email", {
                name,
                email,
                password,
            })
        );
    }
    async function buy(cookie: string, product: string) {
        const { payment } = await json<{ payment: { id: string } }>(
            call(
                "POST",
                `/products/${product}/buy`,
                { brokerId: "loopback" },
                as(cookie)
            )
        );
        return payment.id;
    }
    async function funded(cookie: string, product: string) {
        const payment = await buy(cookie, product);
        const { tradingAccount } = await json<{
            tradingAccount: { id: string };
        }>(call("POST", `/payments/${payment}/complete`, undefined, as(admin)));
        return tradingAccount.id;
    }
    async function snapshot(
        id: string,
        equity: number,
        ts: string,
        positions: unknown[] = []
    ) {
        await call(
            "POST",
            `/ingest/trading-accounts/${id}/snapshots`,
            {
                externalId: `demo-s-${crypto.randomUUID()}`,
                equity,
                balance: equity,
                currency: "USD",
                ts,
                positions,
            },
            ingest
        );
    }
    async function fills(id: string, days: string[], position?: string) {
        await call(
            "POST",
            `/ingest/trading-accounts/${id}/fills`,
            {
                fills: days.map((ts) => {
                    const ref = `demo-f-${crypto.randomUUID()}`;
                    return {
                        externalId: ref,
                        positionId: position ?? ref,
                        symbol: "EURUSD",
                        class: "fx",
                        qty: 1,
                        price: 1.1,
                        side: "buy",
                        ts,
                        multiplier: 100_000,
                        tickSize: 0.000_01,
                        currency: "USD",
                    };
                }),
            },
            ingest
        );
    }
    async function until(
        id: string,
        ok: (a: {
            status: string;
            phaseIndex: number;
            equity: number;
        }) => boolean
    ) {
        for (let i = 0; i < 100; i += 1) {
            // biome-ignore lint/performance/noAwaitInLoops: polls until the account settles
            const res = await call(
                "GET",
                `/ingest/trading-accounts/${id}`,
                undefined,
                ingest
            );
            if (ok(await res.json())) {
                return;
            }
            await new Promise((r) => setTimeout(r, 200));
        }
        throw new Error(`account ${id} did not settle`);
    }

    // The last `n` weekdays before `now`, oldest first, at 15:00 UTC.
    function weekdays(n: number): string[] {
        const out: string[] = [];
        const d = new Date(now);
        while (out.length < n) {
            d.setUTCDate(d.getUTCDate() - 1);
            const day = d.getUTCDay();
            if (day !== 0 && day !== 6) {
                out.unshift(
                    new Date(
                        Date.UTC(
                            d.getUTCFullYear(),
                            d.getUTCMonth(),
                            d.getUTCDate(),
                            15
                        )
                    ).toISOString()
                );
            }
        }
        return out;
    }
    function lastSaturday(): string {
        const d = new Date(now);
        do {
            d.setUTCDate(d.getUTCDate() - 1);
        } while (d.getUTCDay() !== 6);
        return new Date(
            Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 16)
        ).toISOString();
    }

    // Public demo trader: an eval partway to target, and a funded account
    // with a payout waiting for the admin.
    const demo = await trader(
        "Demo Trader",
        demoTrader.email,
        demoTrader.password
    );
    const evalId = await funded(demo, "50k");
    const evalDays = weekdays(2);
    await fills(evalId, evalDays);
    await snapshot(evalId, 5_150_000, evalDays[1] as string);
    await until(evalId, (a) => a.equity === 5_150_000);

    const fundedId = await funded(demo, "50k");
    const passDays = weekdays(4);
    await fills(fundedId, passDays);
    await snapshot(fundedId, 5_300_000, passDays[3] as string);
    await until(fundedId, (a) => a.phaseIndex === 1);
    await snapshot(fundedId, 5_300_000, now.toISOString());
    await until(fundedId, (a) => a.phaseIndex === 1 && a.equity === 5_300_000);
    await call(
        "POST",
        `/trading-accounts/${fundedId}/payouts`,
        { amount: 240_000 },
        as(demo)
    );

    // Second trader: failed on drawdown, and a purchase not yet completed.
    const second = await trader(
        "Sam Patel",
        "sam@example.com",
        crypto.randomUUID()
    );
    const failedId = await funded(second, "50k");
    const failDays = weekdays(1);
    await fills(failedId, failDays);
    await snapshot(failedId, 4_700_000, failDays[0] as string);
    await until(failedId, (a) => a.status === "failed");
    await buy(second, "50k");

    // Third trader: held a position over the weekend, one warning.
    const third = await trader(
        "Alex Kim",
        "alex@example.com",
        crypto.randomUUID()
    );
    const warnedId = await funded(third, weekendProduct);
    const saturday = lastSaturday();
    await snapshot(warnedId, 2_510_000, saturday, [
        {
            id: "demo-weekend",
            symbol: "EURUSD",
            class: "fx",
            qty: 1,
            avgPrice: 1.1,
            openedAt: saturday,
            closedAt: null,
        },
    ]);
    await fills(warnedId, [saturday], "demo-weekend");
    // The warning comes from the fill, which settles after the snapshot.
    for (let i = 0; ; i += 1) {
        // biome-ignore lint/performance/noAwaitInLoops: polls until the fill's warning lands
        const res = await call(
            "GET",
            `/trading-accounts/${warnedId}/breaches`,
            undefined,
            as(admin)
        );
        if (((await res.json()) as { data: unknown[] }).data.length > 0) {
            break;
        }
        if (i === 100) {
            throw new Error(`account ${warnedId} has no warning`);
        }
        await new Promise((r) => setTimeout(r, 200));
    }

    return { traders: 3, accounts: 4, payments: 5, payouts: 1 };
}
