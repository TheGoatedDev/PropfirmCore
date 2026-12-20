import { expect, inject, it as test } from "vitest";

const base = `http://localhost:${process.env.TEST_API_PORT ?? 3000}/v1`;
const mail = inject("mailUrl");
const confirmLink = /https?:\/\/\S+payout-destinations\/confirm\?token=[\w-]+/u;

function cookie(res: Response): string {
    return res.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; ");
}

function send(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {}
) {
    return fetch(`${base}${path}`, {
        method,
        headers: {
            origin: new URL(base).origin,
            ...(body === undefined
                ? {}
                : { "content-type": "application/json" }),
            ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
}

async function signUp(email: string) {
    const res = await send("POST", "/auth/sign-up/email", {
        name: "Ann Lee",
        email,
        password: "password12",
    });
    if (!res.ok) {
        throw new Error(`sign-up failed: ${res.status}`);
    }
    return cookie(res);
}

/** The newest email to `to`, as Mailpit holds it. */
async function lastMail(
    to: string
): Promise<{ Subject: string; Text: string; HTML: string }> {
    const query = encodeURIComponent(`to:${to}`);
    for (let i = 0; i < 50; i += 1) {
        // biome-ignore lint/performance/noAwaitInLoops: poll until Mailpit has the message
        const r = await fetch(`${mail}/api/v1/search?query=${query}`);
        const { messages } = (await r.json()) as { messages: { ID: string }[] };
        const id = messages[0]?.ID;
        if (id) {
            return (await (
                await fetch(`${mail}/api/v1/message/${id}`)
            ).json()) as { Subject: string; Text: string; HTML: string };
        }
        await new Promise((done) => setTimeout(done, 100));
    }
    throw new Error(`no mail to ${to}`);
}

const iban = {
    kind: "bank",
    format: "iban",
    holderName: "Ann Lee",
    currency: "EUR",
    iban: "DE89 3704 0044 0532 0130 00",
};

test("add, confirm by email, hold, remove", async () => {
    const email = `d${Date.now()}@example.com`;
    const trader = await signUp(email);

    const bad = await send(
        "POST",
        "/payout-destinations",
        { ...iban, iban: "DE00 1234" },
        { cookie: trader }
    );
    expect(bad.status).toBe(422);

    const created = await send("POST", "/payout-destinations", iban, {
        cookie: trader,
    });
    expect(created.status).toBe(201);
    const dest = (await created.json()) as {
        id: string;
        status: string;
        label: string;
    };
    expect(dest).toMatchObject({
        status: "unconfirmed",
        label: "IBAN •• 3000",
    });
    // The full IBAN never comes back.
    expect(JSON.stringify(dest)).not.toContain("DE89");

    const message = await lastMail(email);
    expect(message.Subject).toBe("Confirm your payout destination");
    expect(message.HTML).not.toContain("DE89370400440532013000");
    const token = new URL(
        message.Text.match(confirmLink)?.[0] ?? "http://x"
    ).searchParams.get("token");
    expect(token).toBeTruthy();

    const confirmed = await send("POST", "/payout-destinations/confirm", {
        token,
    });
    expect(confirmed.status).toBe(200);
    const held = (await confirmed.json()) as {
        status: string;
        usableAt: string;
    };
    expect(held.status).toBe("held");
    const hours = (Date.parse(held.usableAt) - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(23.9);
    expect(hours).toBeLessThanOrEqual(24);

    const again = await send("POST", "/payout-destinations/confirm", { token });
    expect(again.status).toBe(404);

    // Another trader cannot see or remove it.
    const other = await signUp(`o${Date.now()}@example.com`);
    const otherList = await send("GET", "/payout-destinations", undefined, {
        cookie: other,
    });
    expect(((await otherList.json()) as { data: unknown[] }).data).toHaveLength(
        0
    );
    expect(
        (
            await send("DELETE", `/payout-destinations/${dest.id}`, undefined, {
                cookie: other,
            })
        ).status
    ).toBe(404);

    const list = await send("GET", "/payout-destinations", undefined, {
        cookie: trader,
    });
    expect(
        ((await list.json()) as { data: { id: string }[] }).data.map(
            (d) => d.id
        )
    ).toEqual([dest.id]);

    expect(
        (
            await send("DELETE", `/payout-destinations/${dest.id}`, undefined, {
                cookie: trader,
            })
        ).status
    ).toBe(204);
    const after = await send("GET", "/payout-destinations", undefined, {
        cookie: trader,
    });
    expect(((await after.json()) as { data: unknown[] }).data).toHaveLength(0);
});

test("401 without a session", async () => {
    expect((await send("POST", "/payout-destinations", iban)).status).toBe(401);
    expect((await send("GET", "/payout-destinations")).status).toBe(401);
});
