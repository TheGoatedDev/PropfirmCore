import { checkoutCredentials, createDb } from "@propfirmcore/db";
import { putFirm } from "@propfirmcore/test-utils/firm-fixture";
import { eq } from "drizzle-orm";
import { afterAll, expect, inject, it as test } from "vitest";

const { db, pool } = createDb(inject("databaseUrl"));
afterAll(() => pool.end());

const base = `http://localhost:${process.env.TEST_API_PORT ?? 3000}/v1`;
const { origin } = new URL(base);
const keys = {
    secretKey: "sk_test_51abcDEF0123456789wxyz",
    webhookSecret: "whsec_c2VjcmV0",
};

function cookie(res: Response): string {
    return res.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; ");
}

function send(path: string, init: RequestInit & { cookie?: string } = {}) {
    return fetch(`${base}${path}`, {
        ...init,
        headers: {
            origin,
            "content-type": "application/json",
            ...(init.cookie ? { cookie: init.cookie } : {}),
        },
    });
}

async function signIn(email: string, password: string) {
    const res = await send("/auth/sign-in/email", {
        method: "POST",
        body: JSON.stringify({ email, password }),
    });
    // biome-ignore lint/suspicious/noMisplacedAssertion: test helper, only called inside test bodies
    expect(res.ok).toBe(true);
    return cookie(res);
}

async function signUpTrader() {
    const res = await send("/auth/sign-up/email", {
        method: "POST",
        body: JSON.stringify({
            name: "Keys",
            email: `k${crypto.randomUUID()}@example.com`,
            password: "password12",
        }),
    });
    // biome-ignore lint/suspicious/noMisplacedAssertion: test helper, only called inside test bodies
    expect(res.ok).toBe(true);
    return cookie(res);
}

async function firmWith(admin: string, provider: string) {
    const res = await send("/firm", { cookie: admin });
    const firm = (await res.json()) as {
        checkout: { provider: string };
    } & Record<string, unknown>;
    return { ...firm, checkout: { ...firm.checkout, provider } };
}

test("the Firm cannot switch to Stripe before its keys are set", async () => {
    const admin = await signIn("admin@example.com", "changeme");
    const res = await putFirm(`${base}/firm`, {
        method: "PUT",
        headers: { origin, "content-type": "application/json", cookie: admin },
        body: JSON.stringify(await firmWith(admin, "stripe")),
    });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({
        code: "checkout_credentials_missing",
    });
});

test("an Admin sets Stripe keys; reads show only the mode and last 4", async () => {
    const admin = await signIn("admin@example.com", "changeme");

    const before = await send("/checkout/credentials", { cookie: admin });
    expect(await before.json()).toEqual([
        { provider: "stripe", set: false, mode: null, secretKeyLast4: null },
    ]);

    const bad = await send("/checkout/credentials/stripe", {
        method: "PUT",
        cookie: admin,
        body: JSON.stringify({ ...keys, secretKey: "pk_test_123" }),
    });
    expect(bad.status).toBe(422);

    const put = await send("/checkout/credentials/stripe", {
        method: "PUT",
        cookie: admin,
        body: JSON.stringify(keys),
    });
    expect(put.status).toBe(200);
    const view = [
        { provider: "stripe", set: true, mode: "test", secretKeyLast4: "wxyz" },
    ];
    expect(await put.json()).toEqual(view);
    const listed = await send("/checkout/credentials", { cookie: admin });
    expect(await listed.json()).toEqual(view);

    const rotated = await send("/checkout/credentials/stripe", {
        method: "PUT",
        cookie: admin,
        body: JSON.stringify({ ...keys, secretKey: "sk_test_51rotated9876" }),
    });
    expect(rotated.status).toBe(200);
    const [row] = await db
        .select()
        .from(checkoutCredentials)
        .where(eq(checkoutCredentials.provider, "stripe"));
    expect(row?.secretKey).toBe("sk_test_51rotated9876");

    const firm = await (await send("/firm", { cookie: admin })).text();
    expect(firm).not.toContain("sk_test_");
    expect(firm).not.toContain("whsec_");
});

test("a trader cannot read or set checkout keys", async () => {
    const trader = await signUpTrader();
    expect(
        (await send("/checkout/credentials", { cookie: trader })).status
    ).toBe(403);
    expect(
        (
            await send("/checkout/credentials/stripe", {
                method: "PUT",
                cookie: trader,
                body: JSON.stringify(keys),
            })
        ).status
    ).toBe(403);
    expect((await send("/checkout/credentials")).status).toBe(401);
});
