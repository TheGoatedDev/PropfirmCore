import { putFirm as putFirmWithEtag } from "@propfirmcore/test-utils/firm-fixture";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const base = `http://localhost:${process.env.TEST_API_PORT ?? 3000}/v1`;
const { origin } = new URL(base);
const codeShape = /^[0-9A-HJKMNP-TV-Z]{8}$/u;
const kycRequiredType = /kyc-required$/u;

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
        expect((await call("GET", "/me/affiliate", trader)).status).toBe(404);

        const first = await call("POST", "/me/affiliate", trader);
        expect(first.status).toBe(201);
        const made = await first.json();
        expect(made.code).toMatch(codeShape);
        expect(made.disabled).toBe(false);

        const again = await call("POST", "/me/affiliate", trader);
        expect(again.status).toBe(200);
        expect((await again.json()).code).toBe(made.code);

        const got = await call("GET", "/me/affiliate", trader);
        expect((await got.json()).code).toBe(made.code);
    });

    it("needs a session", async () => {
        expect((await call("POST", "/me/affiliate", "")).status).toBe(401);
    });

    it("is gone while the module is off", async () => {
        const trader = await signUp();
        await call("POST", "/me/affiliate", trader);
        await setModule(false);
        try {
            expect((await call("GET", "/me/affiliate", trader)).status).toBe(
                404
            );
            expect((await call("POST", "/me/affiliate", trader)).status).toBe(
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
    const res = await call("POST", "/me/affiliate", who);
    return { who, code: (await res.json()).code };
}

async function referrals(who: string) {
    const res = await call("GET", "/me/affiliate/referrals", who);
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
        const ok = await call("GET", `/referral-codes/${a.code}`, "");
        expect(ok.status).toBe(200);
        expect(await ok.json()).toEqual({ code: a.code, cookieDays: 30 });
        expect((await call("GET", "/referral-codes/ZZZZZZZZ", "")).status).toBe(
            404
        );
    });

    it("does not refer while the module is off", async () => {
        const a = await newAffiliate();
        await setModule(false);
        try {
            expect(
                (await call("GET", `/referral-codes/${a.code}`, "")).status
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

/** A referred trader buys `productId`; an admin completes it. */
async function referredPurchase(code: string, productId = "50k") {
    const buyer = await signUp({ referralCode: code });
    const buy = await call("POST", `/products/${productId}/buy`, buyer, {
        brokerId: "loopback",
    });
    if (!buy.ok) {
        throw new Error(`buy: ${buy.status}`);
    }
    const paymentId = (await buy.json()).payment.id as string;
    const done = await call("POST", `/payments/${paymentId}/complete`, admin);
    if (!done.ok) {
        throw new Error(`complete: ${done.status}`);
    }
    return { buyer, paymentId };
}

async function earnings(who: string) {
    const res = await call("GET", "/me/affiliate/earnings", who);
    if (res.status !== 200) {
        throw new Error(`earnings: ${res.status}`);
    }
    return res.json();
}

async function entries(who: string) {
    const res = await call("GET", "/me/affiliate/entries", who);
    return (await res.json()).data as {
        kind: string;
        status: string | null;
        amount: number;
        paymentId: string | null;
    }[];
}

describe("commission", () => {
    it("accrues the firm rate on a referred purchase, once", async () => {
        const a = await newAffiliate();
        const { paymentId } = await referredPurchase(a.code);
        // Complete again: replays, accrues nothing more.
        await call("POST", `/payments/${paymentId}/complete`, admin);
        expect(await earnings(a.who)).toEqual({
            currency: "USD",
            accrued: 990,
            held: 0,
            payable: 990,
            paid: 0,
        });
        const list = await entries(a.who);
        expect(list).toHaveLength(1);
        expect(list[0]).toMatchObject({
            kind: "commission",
            status: "accrued",
            amount: 990,
            paymentId,
        });
        const [ref] = await referrals(a.who);
        expect(ref?.purchased).toBe(true);
    });

    it("reverses an unpaid Commission on refund", async () => {
        const a = await newAffiliate();
        const { paymentId } = await referredPurchase(a.code);
        const refund = await call(
            "POST",
            `/payments/${paymentId}/refund`,
            admin
        );
        expect(refund.ok).toBe(true);
        expect((await earnings(a.who)).payable).toBe(0);
        expect((await entries(a.who))[0]?.status).toBe("reversed");
        // A refunded purchase was still bought.
        const [ref] = await referrals(a.who);
        expect(ref?.purchased).toBe(true);
    });

    it("earns nothing on a purchase that was not referred", async () => {
        const a = await newAffiliate();
        const buyer = await signUp();
        await call("POST", "/products/50k/buy", buyer, {
            brokerId: "loopback",
        });
        expect(await entries(a.who)).toHaveLength(0);
    });

    it("earns nothing while the module is off", async () => {
        const a = await newAffiliate();
        const buyer = await signUp({ referralCode: a.code });
        const buy = await call("POST", "/products/50k/buy", buyer, {
            brokerId: "loopback",
        });
        const paymentId = (await buy.json()).payment.id as string;
        await setModule(false);
        try {
            await call("POST", `/payments/${paymentId}/complete`, admin);
        } finally {
            await setModule(true);
        }
        expect(await entries(a.who)).toHaveLength(0);
    });
});

async function affiliateId(who: string): Promise<string> {
    return (await (await call("GET", "/auth/me", who)).json()).id;
}

function pay(id: string, key = crypto.randomUUID()) {
    return fetch(`${base}/affiliates/${id}/payouts`, {
        method: "POST",
        headers: { origin, cookie: admin, "idempotency-key": key },
    });
}

async function patchFirm(change: (live: Record<string, unknown>) => unknown) {
    const live = await (await call("GET", "/firm", admin)).json();
    const res = await putFirmWithEtag(`${base}/firm`, {
        method: "PUT",
        headers: {
            origin,
            "idempotency-key": crypto.randomUUID(),
            "content-type": "application/json",
            cookie: admin,
        },
        body: JSON.stringify(change(live)),
    });
    if (res.status !== 200) {
        throw new Error(`PUT /firm: ${res.status} ${await res.text()}`);
    }
}

describe("staff", () => {
    it("lists Affiliates with totals, for Staff only", async () => {
        const a = await newAffiliate();
        await referredPurchase(a.code);
        const id = await affiliateId(a.who);
        expect((await call("GET", "/affiliates", a.who)).status).toBe(403);
        const one = await (
            await call("GET", `/affiliates/${id}`, admin)
        ).json();
        expect(one).toMatchObject({
            userId: id,
            code: a.code,
            disabled: false,
            referrals: 1,
            earnings: { payable: 990 },
        });
        const list = await call("GET", "/affiliates?sort=-createdAt", admin);
        expect(list.status).toBe(200);
        expect(
            (await list.json()).data.some(
                (x: { userId: string }) => x.userId === id
            )
        ).toBe(true);
    });

    it("adds an Adjustment only with a note", async () => {
        const a = await newAffiliate();
        const id = await affiliateId(a.who);
        const bad = await call("POST", `/affiliates/${id}/adjustments`, admin, {
            amount: 500,
            note: " ",
        });
        expect(bad.status).toBe(422);
        const zero = await call(
            "POST",
            `/affiliates/${id}/adjustments`,
            admin,
            {
                amount: 0,
                note: "x",
            }
        );
        expect(zero.status).toBe(422);
        const ok = await call("POST", `/affiliates/${id}/adjustments`, admin, {
            amount: 500,
            note: "Launch bonus",
        });
        expect(ok.status).toBe(201);
        expect((await ok.json()).earnings.payable).toBe(500);
        expect((await entries(a.who))[0]).toMatchObject({
            kind: "adjustment",
            amount: 500,
        });
    });

    it("pays the whole Payable once, and claws back a later refund", async () => {
        const a = await newAffiliate();
        const id = await affiliateId(a.who);
        expect((await pay(id)).status).toBe(409);

        const { paymentId } = await referredPurchase(a.code);
        await call("POST", `/affiliates/${id}/adjustments`, admin, {
            amount: 10,
            note: "Rounding",
        });
        // Two at once with different keys: one pays, one finds nothing.
        const [x, y] = await Promise.all([pay(id), pay(id)]);
        expect([x.status, y.status].sort()).toEqual([201, 409]);
        const paid = await (x.status === 201 ? x : y).json();
        expect(paid).toMatchObject({ affiliateId: id, amount: 1000 });
        const totals = await earnings(a.who);
        expect(totals).toMatchObject({ payable: 0, paid: 1000 });

        expect(
            (await call("POST", `/payments/${paymentId}/refund`, admin)).ok
        ).toBe(true);
        const after = await earnings(a.who);
        expect(after.payable).toBe(-990);
        const kinds = (await entries(a.who)).map((e) => e.kind);
        expect(kinds).toContain("clawback");
        expect((await pay(id)).status).toBe(409);
    });

    it("replays a payout retried with the same key", async () => {
        const a = await newAffiliate();
        const id = await affiliateId(a.who);
        await referredPurchase(a.code);
        const key = crypto.randomUUID();
        const one = await pay(id, key);
        const two = await pay(id, key);
        expect(one.status).toBe(201);
        expect(two.status).toBe(201);
        expect((await two.json()).id).toBe((await one.json()).id);
    });

    it("disabling stops new referrals and Commission, not the ledger", async () => {
        const a = await newAffiliate();
        const id = await affiliateId(a.who);
        await referredPurchase(a.code);
        const off = await call("POST", `/affiliates/${id}/disable`, admin);
        expect((await off.json()).disabled).toBe(true);
        try {
            expect(
                (await call("GET", `/referral-codes/${a.code}`, "")).status
            ).toBe(404);
            await signUp({ referralCode: a.code });
            expect(await referrals(a.who)).toHaveLength(1);
            expect((await earnings(a.who)).payable).toBe(990);
            const me = await (await call("GET", "/me/affiliate", a.who)).json();
            expect(me.disabled).toBe(true);
        } finally {
            await call("POST", `/affiliates/${id}/enable`, admin);
        }
    });

    it("cannot act on your own Affiliate", async () => {
        const res = await call("POST", "/me/affiliate", admin);
        expect([200, 201]).toContain(res.status);
        const id = await affiliateId(admin);
        const self = await call(
            "POST",
            `/affiliates/${id}/adjustments`,
            admin,
            {
                amount: 100,
                note: "self",
            }
        );
        expect(self.status).toBe(403);
    });

    it("uses the Product's own rate over the firm default", async () => {
        await patchFirm((live) => ({
            ...live,
            products: (live.products as { id: string }[]).map((p) =>
                p.id === "50k" ? { ...p, affiliate: { rate: 0.2 } } : p
            ),
        }));
        try {
            const a = await newAffiliate();
            await referredPurchase(a.code);
            expect((await entries(a.who))[0]).toMatchObject({
                amount: 1980,
                rate: 0.2,
            });
        } finally {
            await patchFirm((live) => ({
                ...live,
                products: (
                    live.products as { id: string; affiliate?: unknown }[]
                ).map(({ affiliate: _, ...p }) => p),
            }));
        }
    });

    it("applies the KYC cash gate to a Commission payout", async () => {
        const a = await newAffiliate();
        const id = await affiliateId(a.who);
        await referredPurchase(a.code);
        await patchFirm((live) => ({
            ...live,
            modules: {
                ...(live.modules as object),
                kyc: { enabled: true, gate: "payout" },
            },
        }));
        try {
            const res = await pay(id);
            expect(res.status).toBe(403);
            const body = await res.json();
            expect(body.type).toMatch(kycRequiredType);
            // Shown as is to Staff and traders.
            expect(body.detail).toBe(
                "Identity verification (KYC) is needed first."
            );
        } finally {
            await patchFirm((live) => ({
                ...live,
                modules: {
                    ...(live.modules as object),
                    kyc: { enabled: false, gate: "payout" },
                },
            }));
        }
    });
});
