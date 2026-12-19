import type { FirmConfig } from "@propfirmcore/contracts/firm";
import { putFirm as putFirmWithEtag } from "@propfirmcore/test-utils/firm-fixture";
import { describe, expect, it } from "vitest";

const base = `http://localhost:${process.env.TEST_API_PORT ?? 3000}/v1`;
const { origin } = new URL(base);

function cookie(res: Response): string {
    return res.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; ");
}

function call(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {}
) {
    return fetch(`${base}${path}`, {
        method,
        headers: {
            origin,
            ...(body === undefined
                ? {}
                : { "content-type": "application/json" }),
            ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
}

async function admin() {
    return cookie(
        await call("POST", "/auth/sign-in/email", {
            email: "admin@example.com",
            password: "changeme",
        })
    );
}

async function trader() {
    const res = await call("POST", "/auth/sign-up/email", {
        name: "Trader",
        email: `kychttp${Date.now()}${Math.random()}@example.com`,
        password: "password12",
    });
    return cookie(res);
}

describe("KYC over HTTP", () => {
    it("sets keys and reads back only set, mode and last 4", async () => {
        const a = await admin();
        const put = await call(
            "PUT",
            "/kyc/credentials/stripe",
            { secretKey: "sk_test_abcd1234", webhookSecret: "whsec_abc" },
            { cookie: a }
        );
        expect(put.status).toBe(200);
        const list = await call("GET", "/kyc/credentials", undefined, {
            cookie: a,
        });
        const views = (await list.json()) as {
            provider: string;
            set: boolean;
            mode: string | null;
            keyLast4: string | null;
        }[];
        expect(views.find((v) => v.provider === "stripe")).toEqual({
            provider: "stripe",
            set: true,
            mode: "test",
            keyLast4: "1234",
        });
        expect(JSON.stringify(views)).not.toContain("whsec_abc");
    });

    it("refuses another provider's keys and non-staff callers", async () => {
        const a = await admin();
        const wrong = await call(
            "PUT",
            "/kyc/credentials/didit",
            { secretKey: "sk_test_abcd1234", webhookSecret: "whsec_abc" },
            { cookie: a }
        );
        expect(wrong.status).toBe(422);
        const t = await trader();
        const forbidden = await call("GET", "/kyc/credentials", undefined, {
            cookie: t,
        });
        expect(forbidden.status).toBe(403);
    });

    it("refuses a switch to a provider without keys", async () => {
        const a = await admin();
        const live = (await (
            await call("GET", "/firm", undefined, { cookie: a })
        ).json()) as FirmConfig;
        const res = await putFirmWithEtag(`${base}/firm`, {
            method: "PUT",
            headers: {
                origin,
                "content-type": "application/json",
                cookie: a,
            },
            body: JSON.stringify({
                ...live,
                modules: {
                    ...live.modules,
                    kyc: { ...live.modules.kyc, provider: "veriff" },
                },
            }),
        });
        expect(res.status).toBe(422);
        expect(await res.json()).toMatchObject({
            code: "kyc_credentials_missing",
        });
    });

    it("a PUT /firm without a KYC provider keeps the current one", async () => {
        const a = await admin();
        const res = await call("GET", "/firm", undefined, { cookie: a });
        const live = (await res.json()) as FirmConfig;
        const { provider: _, ...kycWithout } = live.modules.kyc;
        const put = await putFirmWithEtag(`${base}/firm`, {
            method: "PUT",
            headers: {
                origin,
                "content-type": "application/json",
                cookie: a,
            },
            body: JSON.stringify({
                ...live,
                modules: { ...live.modules, kyc: kycWithout },
            }),
        });
        expect(put.status).toBe(200);
        const after = (await put.json()) as FirmConfig;
        expect(after.modules.kyc.provider).toBe(live.modules.kyc.provider);
    });

    it("webhooks: unsigned is 401, unknown provider is 422", async () => {
        const unsigned = await call("POST", "/kyc-webhooks/stripe", {});
        expect(unsigned.status).toBe(401);
        const unknown = await call("POST", "/kyc-webhooks/nope", {});
        expect(unknown.status).toBe(422);
    });

    it("a trader cannot start a check while KYC is off", async () => {
        const t = await trader();
        const res = await call("POST", "/me/kyc/session", undefined, {
            cookie: t,
        });
        expect(res.status).toBe(409);
        expect(await res.json()).toMatchObject({ code: "kyc_off" });
    });
});
