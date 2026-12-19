import { createDb, idempotencyKeys } from "@propfirmcore/db";
import { lt } from "drizzle-orm";
import { afterAll, expect, inject, it as test } from "vitest";

const base = `http://localhost:${process.env.TEST_API_PORT ?? 3000}/v1`;
const origin = new URL(base).origin;

const { db, pool } = createDb(inject("databaseUrl"));
afterAll(() => pool.end());

function cookie(res: Response): string {
    return res.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; ");
}

function buy(trader: string, body: unknown, key?: string) {
    return fetch(`${base}/products/50k/buy`, {
        method: "POST",
        headers: {
            origin,
            cookie: trader,
            "content-type": "application/json",
            ...(key ? { "idempotency-key": key } : {}),
        },
        body: JSON.stringify(body),
    });
}

async function payments(trader: string): Promise<unknown[]> {
    const res = await fetch(`${base}/payments`, {
        headers: { origin, cookie: trader },
    });
    return ((await res.json()) as { data: unknown[] }).data;
}

test("buy needs an Idempotency-Key and replays a retry", async () => {
    const signup = await fetch(`${base}/auth/sign-up/email`, {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify({
            name: "Trader",
            email: `idem${Date.now()}@example.com`,
            password: "password12",
        }),
    });
    expect(signup.ok).toBe(true);
    const trader = cookie(signup);

    const missing = await buy(trader, { brokerId: "loopback" });
    expect(missing.status).toBe(422);
    expect(((await missing.json()) as { code: string }).code).toBe(
        "validation_failed"
    );

    const key = crypto.randomUUID();
    const first = await buy(trader, { brokerId: "loopback" }, key);
    expect(first.status).toBe(200);
    const firstBody = await first.text();

    const retry = await buy(trader, { brokerId: "loopback" }, key);
    expect(retry.status).toBe(200);
    expect(retry.headers.get("idempotent-replayed")).toBe("true");
    expect(await retry.text()).toBe(firstBody);
    expect(await payments(trader)).toHaveLength(1);

    const reused = await buy(trader, { brokerId: "other" }, key);
    expect(reused.status).toBe(422);
    expect(((await reused.json()) as { code: string }).code).toBe(
        "idempotency_key_reused"
    );
});

test("expires keys older than 24h", async () => {
    const day = 24 * 60 * 60 * 1000;
    await db.insert(idempotencyKeys).values({
        scope: "anonymous",
        key: `old-${crypto.randomUUID()}`,
        method: "POST",
        path: "/v1/products/50k/buy",
        requestHash: "x",
        status: 200,
        body: "{}",
        createdAt: new Date(Date.now() - day - 60_000),
    });

    // Any keyed POST sweeps expired rows.
    await buy("", { brokerId: "loopback" }, crypto.randomUUID());

    const stale = await db
        .select()
        .from(idempotencyKeys)
        .where(lt(idempotencyKeys.createdAt, new Date(Date.now() - day)));
    expect(stale).toEqual([]);
});
