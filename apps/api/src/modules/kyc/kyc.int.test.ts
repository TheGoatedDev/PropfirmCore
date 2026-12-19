import type { FirmConfig } from "@propfirmcore/contracts/firm";
import {
    addProductInUse,
    putFirm as putFirmWithEtag,
} from "@propfirmcore/test-utils/firm-fixture";
import { expect, it as test } from "vitest";

const kycRequiredType = /\/problems\/kyc-required$/u;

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
    headers: Record<string, string> = {},
    method = "POST"
): Promise<Response> {
    return fetch(`${base}${path}`, {
        method,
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

function putFirm(cookieHeader: string, body: unknown): Promise<Response> {
    return putFirmWithEtag(`${base}/firm`, {
        method: "PUT",
        headers: {
            origin: new URL(base).origin,
            "idempotency-key": crypto.randomUUID(),
            "content-type": "application/json",
            cookie: cookieHeader,
        },
        body: JSON.stringify(body),
    });
}

async function getFirm(cookieHeader: string): Promise<FirmConfig> {
    const res = await fetch(`${base}/firm`, {
        headers: { cookie: cookieHeader },
    });
    // biome-ignore lint/suspicious/noMisplacedAssertion: test helper, only called inside test bodies
    expect(res.status).toBe(200);
    return (await res.json()) as FirmConfig;
}

test("kyc payout gate blocks cash until admin verifies", async () => {
    const admin = cookie(
        await post("/auth/sign-in/email", {
            email: "admin@example.com",
            password: "changeme",
        })
    );

    const email = `kyc${Date.now()}@example.com`;
    const signup = await post("/auth/sign-up/email", {
        name: "Trader",
        email,
        password: "password12",
    });
    expect(signup.ok).toBe(true);
    const trader = cookie(signup);
    // Other files leave products in use; this test must not drop them.
    await addProductInUse(admin, trader);

    const meOff = await fetch(`${base}/auth/me`, {
        headers: {
            origin: new URL(base).origin,
            "idempotency-key": crypto.randomUUID(),
            cookie: trader,
        },
    });
    expect(meOff.ok).toBe(true);
    const offWho = (await meOff.json()) as {
        id: string;
        kycVerified: boolean;
        kyc: unknown;
    };
    expect(offWho.kycVerified).toBe(false);
    expect(offWho).toMatchObject({ kycStatus: "none", kycLastError: null });
    expect(offWho.kyc).toBeNull();

    // Build on the live config: other files add products this must keep.
    const live = await getFirm(admin);
    const enabled = {
        ...live,
        modules: {
            ...live.modules,
            kyc: {
                enabled: true,
                gate: "payout" as const,
                provider: "manual" as const,
            },
        },
    };
    try {
        expect((await putFirm(admin, enabled)).ok).toBe(true);

        const meOn = await fetch(`${base}/auth/me`, {
            headers: {
                origin: new URL(base).origin,
                "idempotency-key": crypto.randomUUID(),
                cookie: trader,
            },
        });
        const onWho = (await meOn.json()) as {
            kycVerified: boolean;
            kyc: { enabled: boolean; gate: string } | null;
        };
        expect(onWho.kyc).toEqual({
            enabled: true,
            gate: "payout",
            provider: "manual",
        });

        const forbidden = await post(
            `/users/${offWho.id}/kyc`,
            { kycVerified: true },
            { cookie: trader },
            "PUT"
        );
        expect(forbidden.status).toBe(403);

        const buy = await post(
            "/products/50k/buy",
            { brokerId: "loopback" },
            { cookie: trader }
        );
        expect(buy.ok).toBe(true);
        const bought = (await buy.json()) as { payment: { id: string } };
        const done = await post(
            `/payments/${bought.payment.id}/complete`,
            undefined,
            { cookie: admin }
        );
        expect(done.ok).toBe(true);
        const { tradingAccount } = (await done.json()) as {
            tradingAccount: { id: string };
        };
        const { id } = tradingAccount;
        const ingest = { Authorization: "Bearer dev" };

        const snap = await post(
            `/ingest/trading-accounts/${id}/snapshots`,
            {
                externalId: `kyc-eval-${Date.now()}`,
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
            {
                fills: days.map((ts, i) => ({
                    externalId: `kyc-f-${Date.now()}-${i}`,
                    positionId: "p1",
                    symbol: "EURUSD",
                    class: "fx",
                    qty: 1,
                    price: 1,
                    side: "buy",
                    ts,
                    multiplier: 1,
                    tickSize: 0.0001,
                    currency: "USD",
                })),
            },
            ingest
        );
        expect(fills.status).toBe(202);
        await expect
            .poll(
                async () => {
                    const res = await fetch(`${base}/trading-accounts/${id}`, {
                        headers: { cookie: trader },
                    });
                    const acc = (await res.json()) as { phaseIndex: number };
                    return acc.phaseIndex;
                },
                { timeout: 10_000 }
            )
            .toBe(1);

        const fundedSnap = await post(
            `/ingest/trading-accounts/${id}/snapshots`,
            {
                externalId: `kyc-funded-${Date.now()}`,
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
            .poll(
                async () => {
                    const res = await fetch(`${base}/trading-accounts/${id}`, {
                        headers: { cookie: trader },
                    });
                    const acc = (await res.json()) as { equity: number };
                    return acc.equity;
                },
                { timeout: 10_000 }
            )
            .toBe(5_300_000);

        const blocked = await post(
            `/trading-accounts/${id}/payouts`,
            { amount: 10_000 },
            { cookie: trader }
        );
        expect(blocked.status).toBe(403);
        expect(blocked.headers.get("content-type")).toBe(
            "application/problem+json"
        );
        expect(await blocked.json()).toMatchObject({
            type: expect.stringMatching(kycRequiredType),
            status: 403,
            code: "kyc_required",
        });

        const verified = await post(
            `/users/${offWho.id}/kyc`,
            { kycVerified: true },
            { cookie: admin },
            "PUT"
        );
        expect(verified.ok).toBe(true);

        const staffList = await fetch(`${base}/trading-accounts?q=${id}`, {
            headers: { cookie: admin },
        });
        const listed = (await staffList.json()) as {
            data: {
                id: string;
                kycVerified?: boolean;
                kyc?: { kycStatus: string };
            }[];
        };
        const row = listed.data.find((a) => a.id === id);
        expect(row?.kycVerified).toBe(true);
        expect(row?.kyc?.kycStatus).toBe("verified");

        const meVerified = await fetch(`${base}/auth/me`, {
            headers: { cookie: trader },
        });
        expect(await meVerified.json()).toMatchObject({
            kycVerified: true,
            kycStatus: "verified",
            kycLastError: null,
        });

        const users = await fetch(
            `${base}/users?q=${encodeURIComponent(email)}`,
            { headers: { cookie: admin } }
        );
        const usersBody = (await users.json()) as {
            data: { email: string; kycStatus: string }[];
        };
        expect(usersBody.data.find((u) => u.email === email)?.kycStatus).toBe(
            "verified"
        );

        const okReq = await post(
            `/trading-accounts/${id}/payouts`,
            { amount: 10_000 },
            { cookie: trader }
        );
        expect(okReq.ok, await okReq.clone().text()).toBe(true);
    } finally {
        const now = await getFirm(admin);
        const restored = await putFirm(admin, {
            ...now,
            modules: live.modules,
        });
        expect(restored.ok).toBe(true);
    }
});
