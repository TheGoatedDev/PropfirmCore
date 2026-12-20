import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { kycSecrets } from "./kyc-credentials.ts";
import { signRequest, sumsubAdapter, toKycEvent } from "./sumsub.ts";

const keys = {
    appToken: "sbx:app-token",
    secretKey: "secret-key-1",
    webhookSecret: "hook-secret-1",
    levelName: "basic-kyc-level",
};

afterEach(() => {
    kycSecrets.delete("sumsub");
    vi.restoreAllMocks();
});

const reviewed = (extra: Record<string, unknown>) => ({
    type: "applicantReviewed",
    applicantId: "65a1",
    externalUserId: "u1",
    createdAtMs: "2026-12-19 10:00:00.000",
    ...extra,
});

describe("Sumsub toKycEvent", () => {
    it("GREEN verifies; refs cover the applicant and our user id", () => {
        expect(
            toKycEvent(reviewed({ reviewResult: { reviewAnswer: "GREEN" } }))
        ).toEqual({
            type: "applicantReviewed",
            userId: "u1",
            ref: "65a1",
            refs: ["65a1", "user:u1"],
            status: "verified",
            error: null,
            providerCode: null,
            occurredAt: new Date("2026-12-19T10:00:00.000Z"),
        });
    });

    it("RED RETRY asks again with the mapped label; RED FINAL rejects", () => {
        expect(
            toKycEvent(
                reviewed({
                    reviewResult: {
                        reviewAnswer: "RED",
                        reviewRejectType: "RETRY",
                        rejectLabels: ["SOMETHING_NEW", "EXPIRATION_DATE"],
                    },
                })
            )
        ).toMatchObject({
            status: "requires_input",
            error: "document_expired",
            providerCode: "EXPIRATION_DATE",
        });
        expect(
            toKycEvent(
                reviewed({
                    reviewResult: {
                        reviewAnswer: "RED",
                        reviewRejectType: "FINAL",
                        rejectLabels: ["SANCTIONS"],
                    },
                })
            )
        ).toMatchObject({
            status: "rejected",
            error: "other",
            providerCode: "SANCTIONS",
        });
    });

    it("pending, reset; ignores other types and bodies without our user", () => {
        expect(
            toKycEvent({ ...reviewed({}), type: "applicantPending" })?.status
        ).toBe("pending");
        expect(
            toKycEvent({ ...reviewed({}), type: "applicantReset" })?.status
        ).toBe("none");
        expect(
            toKycEvent({ ...reviewed({}), type: "applicantCreated" })
        ).toBeNull();
        expect(
            toKycEvent({ type: "applicantPending", applicantId: "65a1" })
        ).toBeNull();
    });
});

describe("Sumsub signatures", () => {
    const body = JSON.stringify(
        reviewed({ reviewResult: { reviewAnswer: "GREEN" } })
    );
    const digest = (alg: string) =>
        createHmac(alg, keys.webhookSecret).update(body).digest("hex");

    it("accepts SHA-256 and SHA-512 digests of the raw body", async () => {
        kycSecrets.set("sumsub", keys);
        const results = await Promise.all(
            (
                [
                    ["sha256", "HMAC_SHA256_HEX"],
                    ["sha512", "HMAC_SHA512_HEX"],
                ] as const
            ).map(([alg, name]) =>
                sumsubAdapter.parseWebhook(
                    new Headers({
                        "x-payload-digest": digest(alg),
                        "x-payload-digest-alg": name,
                    }),
                    body
                )
            )
        );
        expect(results.map((r) => r._unsafeUnwrap()?.status)).toEqual([
            "verified",
            "verified",
        ]);
    });

    it("refuses SHA-1, a wrong digest and missing keys", async () => {
        const sha1 = new Headers({
            "x-payload-digest": digest("sha1"),
            "x-payload-digest-alg": "HMAC_SHA1_HEX",
        });
        expect((await sumsubAdapter.parseWebhook(sha1, body)).isErr()).toBe(
            true
        );
        kycSecrets.set("sumsub", keys);
        expect((await sumsubAdapter.parseWebhook(sha1, body)).isErr()).toBe(
            true
        );
        const wrong = new Headers({ "x-payload-digest": "ab".repeat(32) });
        expect((await sumsubAdapter.parseWebhook(wrong, body)).isErr()).toBe(
            true
        );
    });

    it("signs API calls over ts, method, path and body", async () => {
        kycSecrets.set("sumsub", keys);
        const fetchSpy = vi
            .spyOn(globalThis, "fetch")
            .mockResolvedValue(
                Response.json({ url: "https://in.sumsub.com/websdk/p/abc" })
            );
        const s = await sumsubAdapter.start({
            userId: "u1",
            resumeRef: null,
            returnUrl: "http://trader.test/kyc/return",
        });
        expect(s).toEqual({
            ref: "user:u1",
            url: "https://in.sumsub.com/websdk/p/abc",
        });
        const [url, init] = fetchSpy.mock.calls[0] ?? [];
        expect(String(url)).toBe(
            "https://api.sumsub.com/resources/sdkIntegrations/levels/-/websdkLink"
        );
        const h = new Headers(init?.headers);
        const ts = Number(h.get("X-App-Access-Ts"));
        expect(h.get("X-App-Token")).toBe(keys.appToken);
        expect(h.get("X-App-Access-Sig")).toBe(
            signRequest(
                keys.secretKey,
                ts,
                "POST",
                "/resources/sdkIntegrations/levels/-/websdkLink",
                String(init?.body)
            )
        );
        expect(JSON.parse(String(init?.body))).toMatchObject({
            levelName: "basic-kyc-level",
            userId: "u1",
        });
        expect(signRequest("k", 1_607_551_635, "post", "/a?b=1", "{}")).toBe(
            createHmac("sha256", "k")
                .update("1607551635POST/a?b=1{}")
                .digest("hex")
        );
    });
});
