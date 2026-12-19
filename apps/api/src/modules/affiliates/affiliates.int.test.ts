import { putFirm as putFirmWithEtag } from "@propfirmcore/test-utils/firm-fixture";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const base = `http://localhost:${process.env.TEST_API_PORT ?? 3000}/v1`;
const { origin } = new URL(base);
const codeShape = /^[0-9A-HJKMNP-TV-Z]{8}$/u;

function cookie(res: Response): string {
    return res.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; ");
}

function call(
    method: string,
    path: string,
    who: string,
    body?: unknown
): Promise<Response> {
    return fetch(`${base}${path}`, {
        method,
        headers: {
            origin,
            "idempotency-key": crypto.randomUUID(),
            cookie: who,
            ...(body === undefined
                ? {}
                : { "content-type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
}

async function signIn(email: string, password: string): Promise<string> {
    return cookie(
        await call("POST", "/auth/sign-in/email", "", { email, password })
    );
}

async function signUp(extra: Record<string, unknown> = {}): Promise<string> {
    const res = await call("POST", "/auth/sign-up/email", "", {
        name: "Trader",
        email: `aff-${crypto.randomUUID()}@example.com`,
        password: "password12",
        ...extra,
    });
    if (!res.ok) {
        throw new Error(`sign-up: ${res.status}`);
    }
    return cookie(res);
}

let admin = "";

async function setModule(on: boolean) {
    const live = await (await call("GET", "/firm", admin)).json();
    const res = await putFirmWithEtag(`${base}/firm`, {
        method: "PUT",
        headers: {
            origin,
            "idempotency-key": crypto.randomUUID(),
            "content-type": "application/json",
            cookie: admin,
        },
        body: JSON.stringify({
            ...live,
            modules: { ...live.modules, affiliates: on },
        }),
    });
    if (res.status !== 200) {
        throw new Error(`PUT /firm: ${res.status}`);
    }
}

beforeAll(async () => {
    admin = await signIn("admin@example.com", "changeme");
    await setModule(true);
});

afterAll(async () => {
    await setModule(false);
});

describe("opt in", () => {
    it("makes one code, and returns it again", async () => {
        const trader = await signUp();
        expect((await call("GET", "/affiliates/me", trader)).status).toBe(404);

        const first = await call("POST", "/affiliates/me", trader);
        expect(first.status).toBe(201);
        const made = await first.json();
        expect(made.code).toMatch(codeShape);
        expect(made.disabled).toBe(false);

        const again = await call("POST", "/affiliates/me", trader);
        expect(again.status).toBe(200);
        expect((await again.json()).code).toBe(made.code);

        const got = await call("GET", "/affiliates/me", trader);
        expect((await got.json()).code).toBe(made.code);
    });

    it("needs a session", async () => {
        expect((await call("POST", "/affiliates/me", "")).status).toBe(401);
    });

    it("is gone while the module is off", async () => {
        const trader = await signUp();
        await call("POST", "/affiliates/me", trader);
        await setModule(false);
        try {
            expect((await call("GET", "/affiliates/me", trader)).status).toBe(
                404
            );
            expect((await call("POST", "/affiliates/me", trader)).status).toBe(
                404
            );
            const me = await (await call("GET", "/auth/me", trader)).json();
            expect(me.affiliates).toBe(false);
        } finally {
            await setModule(true);
        }
    });
});

async function newAffiliate(): Promise<{ who: string; code: string }> {
    const who = await signUp();
    const res = await call("POST", "/affiliates/me", who);
    return { who, code: (await res.json()).code };
}

async function referrals(who: string) {
    const res = await call("GET", "/affiliates/me/referrals", who);
    if (res.status !== 200) {
        throw new Error(`referrals: ${res.status}`);
    }
    return (await res.json()).data as {
        joinedAt: string;
        purchased: boolean;
    }[];
}

describe("attribution", () => {
    it("refers a sign-up that brings the code, in any case", async () => {
        const a = await newAffiliate();
        await signUp({ referralCode: a.code.toLowerCase() });
        const list = await referrals(a.who);
        expect(list).toHaveLength(1);
        expect(list[0]?.purchased).toBe(false);
    });

    it("ignores an unknown code and still signs up", async () => {
        const a = await newAffiliate();
        await signUp({ referralCode: "ZZZZZZZZ" });
        await signUp({ referralCode: "not a code" });
        expect(await referrals(a.who)).toHaveLength(0);
    });

    it("answers the public code check", async () => {
        const a = await newAffiliate();
        const ok = await call("GET", `/affiliates/codes/${a.code}`, "");
        expect(ok.status).toBe(200);
        expect(await ok.json()).toEqual({ code: a.code, cookieDays: 30 });
        expect(
            (await call("GET", "/affiliates/codes/ZZZZZZZZ", "")).status
        ).toBe(404);
    });

    it("does not refer while the module is off", async () => {
        const a = await newAffiliate();
        await setModule(false);
        try {
            expect(
                (await call("GET", `/affiliates/codes/${a.code}`, "")).status
            ).toBe(404);
            await signUp({ referralCode: a.code });
        } finally {
            await setModule(true);
        }
        expect(await referrals(a.who)).toHaveLength(0);
    });

    it("cannot set the referrer from the body", async () => {
        const a = await newAffiliate();
        const res = await call("POST", "/auth/sign-up/email", "", {
            name: "Trader",
            email: `aff-${crypto.randomUUID()}@example.com`,
            password: "password12",
            referredById: "someone",
        });
        expect(res.ok).toBe(false);
        expect(await referrals(a.who)).toHaveLength(0);
    });
});
