import { expect, it as test } from "vitest";

const isoTimestamp = /^\d{4}-\d\d-\d\dT.*Z$/u;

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

async function signUp(prefix: string): Promise<string> {
    const res = await post("/auth/sign-up/email", {
        name: "Trader",
        email: `${prefix}${Date.now()}@example.com`,
        password: "password12",
    });
    // biome-ignore lint/suspicious/noMisplacedAssertion: test helper, only called inside test bodies
    expect(res.ok).toBe(true);
    return cookie(res);
}

async function buyPaid(trader: string): Promise<string> {
    const { data: products } = (await (
        await fetch(`${base}/products`, { headers: { cookie: trader } })
    ).json()) as {
        data: {
            id: string;
            brokers: { id: string }[];
            phases: { fee?: number }[];
        }[];
    };
    const product = products.find((p) => (p.phases[0]?.fee ?? 0) > 0);
    if (!product?.brokers[0]) {
        throw new Error("no paid product");
    }
    const res = await post(
        `/products/${product.id}/buy`,
        { brokerId: product.brokers[0].id },
        { cookie: trader }
    );
    // biome-ignore lint/suspicious/noMisplacedAssertion: test helper, only called inside test bodies
    expect(res.ok).toBe(true);
    const body = (await res.json()) as { payment: { id: string } };
    return body.payment.id;
}

interface Payment {
    id: string;
    status: string;
    userId: string;
}

test("lists payments: admin sees all, a trader sees only their own", async () => {
    const anon = await fetch(`${base}/payments`);
    expect(anon.status).toBe(401);

    const a = await signUp("pa");
    const b = await signUp("pb");
    const aPayment = await buyPaid(a);
    const bPayment = await buyPaid(b);

    const mine = await fetch(`${base}/payments`, { headers: { cookie: a } });
    expect(mine.status).toBe(200);
    const mineIds = ((await mine.json()) as { data: Payment[] }).data.map(
        (p) => p.id
    );
    expect(mineIds).toContain(aPayment);
    expect(mineIds).not.toContain(bPayment);

    const signin = await post("/auth/sign-in/email", {
        email: "admin@example.com",
        password: "changeme",
    });
    expect(signin.ok).toBe(true);
    // Other int files (the spec replays) add many payments: read newest first.
    const all = await fetch(`${base}/payments?limit=200&sort=-createdAt`, {
        headers: { cookie: cookie(signin) },
    });
    expect(all.status).toBe(200);
    const allRows = ((await all.json()) as { data: Payment[] }).data;
    const allIds = allRows.map((p) => p.id);
    expect(allIds).toContain(aPayment);
    expect(allIds).toContain(bPayment);
    expect(allRows.find((p) => p.id === aPayment)?.status).toBe("pending");
});

test("pages payments by createdAt, newest first with sort=-createdAt", async () => {
    const trader = await signUp("ps");
    const first = await buyPaid(trader);
    const second = await buyPaid(trader);

    interface Page {
        data: (Payment & { createdAt: string })[];
        nextCursor: string | null;
    }
    const list = async (query: string): Promise<Page> => {
        const res = await fetch(`${base}/payments?${query}`, {
            headers: { cookie: trader },
        });
        expect(res.status).toBe(200);
        return (await res.json()) as Page;
    };

    const oldest = await list("limit=1");
    expect(oldest.data.map((p) => p.id)).toEqual([first]);
    expect(oldest.data[0]?.createdAt).toMatch(isoTimestamp);

    const newest = await list("limit=1&sort=-createdAt");
    expect(newest.data.map((p) => p.id)).toEqual([second]);
    expect(newest.nextCursor).not.toBeNull();
    const next = await list(
        `limit=1&sort=-createdAt&cursor=${newest.nextCursor}`
    );
    expect(next.data.map((p) => p.id)).toEqual([first]);
    expect(next.nextCursor).toBeNull();

    const bad = await fetch(`${base}/payments?sort=amount`, {
        headers: { cookie: trader },
    });
    expect(bad.status).toBe(422);
});
