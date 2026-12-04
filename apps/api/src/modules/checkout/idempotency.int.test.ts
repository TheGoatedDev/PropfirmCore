import { expect, it } from "vitest";

const base = `http://localhost:${process.env.TEST_API_PORT ?? 3000}/v1`;
const origin = new URL(base).origin;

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
    const body = (await res.json()) as unknown[] | { data: unknown[] };
    return Array.isArray(body) ? body : body.data;
}

it("buy needs an Idempotency-Key and replays a retry", async () => {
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
        "validation_failed",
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
        "idempotency_key_reused",
    );
});
