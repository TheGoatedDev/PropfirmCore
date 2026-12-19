import { createDb, payoutDestinations } from "@propfirmcore/db";
import { eq } from "drizzle-orm";
import { afterAll, expect, inject, it as test } from "vitest";

const { db, pool } = createDb(inject("databaseUrl"));
afterAll(() => pool.end());

const base = `http://localhost:${process.env.TEST_API_PORT ?? 3000}/v1`;
const ingest = { Authorization: "Bearer dev" };
const origin = { origin: new URL(base).origin };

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
            ...origin,
            "idempotency-key": crypto.randomUUID(),
            ...(body === undefined
                ? {}
                : { "content-type": "application/json" }),
            ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
}

function fill(ts: string, id: string) {
    return {
        externalId: id,
        positionId: id,
        symbol: "EURUSD",
        class: "fx" as const,
        qty: 1,
        price: 1.1,
        side: "buy" as const,
        ts,
        multiplier: 100_000,
        tickSize: 0.000_01,
        currency: "USD",
    };
}

async function account(id: string) {
    const g = await fetch(`${base}/ingest/trading-accounts/${id}`, {
        headers: { ...origin, ...ingest },
    });
    return g.json() as Promise<{
        equity: number;
        dailyStartEquity: number;
        phaseIndex: number;
        status: string;
    }>;
}

test("approve debit then net snapshot stays active", async () => {
    const email = `p${Date.now()}@example.com`;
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
    const { id } = tradingAccount;

    const snap = await post(
        `/ingest/trading-accounts/${id}/snapshots`,
        {
            externalId: `p-eval-${Date.now()}`,
            equity: 5_300_000,
            balance: 5_300_000,
            currency: "USD",
            ts: "2026-01-15T16:00:00.000Z",
            positions: [],
        },
        ingest
    );
    expect(snap.status).toBe(202);

    const days = [
        "2026-01-12T16:00:00.000Z",
        "2026-01-13T16:00:00.000Z",
        "2026-01-14T16:00:00.000Z",
        "2026-01-15T16:00:00.000Z",
    ];
    const fills = await post(
        `/ingest/trading-accounts/${id}/fills`,
        { fills: days.map((ts, i) => fill(ts, `p-f-${Date.now()}-${i}`)) },
        ingest
    );
    expect(fills.status).toBe(202);

    await expect
        .poll(async () => (await account(id)).phaseIndex, { timeout: 10_000 })
        .toBe(1);

    const fundedSnap = await post(
        `/ingest/trading-accounts/${id}/snapshots`,
        {
            externalId: `p-funded-${Date.now()}`,
            equity: 5_300_000,
            balance: 5_300_000,
            currency: "USD",
            ts: "2026-01-16T16:00:00.000Z",
            positions: [],
        },
        ingest
    );
    expect(fundedSnap.status).toBe(202);

    await expect
        .poll(async () => (await account(id)).equity, { timeout: 10_000 })
        .toBe(5_300_000);

    const added = await post(
        "/payout-destinations",
        {
            kind: "bank",
            format: "iban",
            holderName: "Ann Lee",
            currency: "EUR",
            iban: "DE89370400440532013000",
        },
        { cookie: trader.cookie }
    );
    expect(added.status).toBe(201);
    const dest = (await added.json()) as { id: string };
    const unconfirmed = await post(
        `/trading-accounts/${id}/payouts`,
        { amount: 240_000, destinationId: dest.id },
        { cookie: trader.cookie }
    );
    expect(unconfirmed.status).toBe(409);
    expect((await unconfirmed.json()).code).toBe("destination_not_usable");
    // Skip the email and the 24h hold: confirmed a minute ago, usable now.
    await db
        .update(payoutDestinations)
        .set({
            confirmedAt: new Date(),
            usableAt: new Date(Date.now() - 60_000),
        })
        .where(eq(payoutDestinations.id, dest.id));

    const req = await post(
        `/trading-accounts/${id}/payouts`,
        { amount: 240_000, destinationId: dest.id },
        { cookie: trader.cookie }
    );
    expect(req.status).toBe(201);
    const payout = (await req.json()) as {
        id: string;
        amount: number;
        currency: string;
        destination: { label: string; holderName: string } | null;
        traderName: string;
    };
    expect(payout.destination).toEqual({
        kind: "bank",
        label: "IBAN •• 3000",
        holderName: "Ann Lee",
    });
    expect(payout.traderName).toBe("Trader");
    // Removing the destination later does not touch the payout's copy.
    const removed = await fetch(`${base}/payout-destinations/${dest.id}`, {
        method: "DELETE",
        headers: { ...origin, cookie: trader.cookie },
    });
    expect(removed.status).toBe(204);
    // Money on the wire is integer minor units with an ISO 4217 code.
    expect(payout.amount).toBe(240_000);
    expect(payout.currency).toBe("USD");

    const approved = await post(`/payouts/${payout.id}/approve`, undefined, {
        cookie: admin.cookie,
    });
    expect(approved.ok).toBe(true);
    const book = await account(id);
    expect(book.equity).toBe(5_060_000);
    expect(book.dailyStartEquity).toBe(5_060_000);
    expect(book.status).toBe("active");

    const exported = await fetch(`${base}/payouts/export`, {
        headers: { cookie: admin.cookie, accept: "text/csv" },
    });
    expect(exported.status).toBe(200);
    expect(exported.headers.get("content-type")).toContain("text/csv");
    expect(await exported.text()).toContain(
        `${payout.id},Trader,${email},${id},2400.00,USD,`
    );
    const csvLine = (
        await (
            await fetch(`${base}/payouts/export`, {
                headers: { cookie: admin.cookie },
            })
        ).text()
    )
        .split("\r\n")
        .find((l) => l.startsWith(payout.id));
    expect(csvLine).toContain(",iban,Ann Lee,DE89370400440532013000,,,,,EUR,");
    const traderExport = await fetch(`${base}/payouts/export`, {
        headers: { cookie: trader.cookie },
    });
    expect(traderExport.status).toBe(403);

    const net = await post(
        `/ingest/trading-accounts/${id}/snapshots`,
        {
            externalId: `p-net-${Date.now()}`,
            equity: 5_060_000,
            balance: 5_060_000,
            currency: "USD",
            ts: "2026-01-16T16:00:00.000Z",
            positions: [],
        },
        ingest
    );
    expect(net.status).toBe(202);

    await expect
        .poll(
            async () => {
                const a = await account(id);
                return a.equity === 5_060_000 ? a.status : "";
            },
            { timeout: 10_000 }
        )
        .toBe("active");
});
