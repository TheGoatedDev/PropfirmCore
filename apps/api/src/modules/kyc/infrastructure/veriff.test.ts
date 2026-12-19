import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { kycSecrets } from "./kyc-credentials.ts";
import { toKycEvent, veriffAdapter } from "./veriff.ts";

const keys = {
    apiKey: "veriff-api-key",
    sharedSecret: "veriff-shared-secret",
    baseUrl: "https://api-eu.veriff.com",
};

afterEach(() => {
    kycSecrets.delete("veriff");
    vi.restoreAllMocks();
});

/** A decision as Veriff sends it, PII included. */
const decision = (status: string, reasonCode: number | null = null) => ({
    status: "success",
    verification: {
        id: "sess-1",
        attemptId: "att-1",
        status,
        code: 9001,
        reason: "free text",
        reasonCode,
        vendorData: "u1",
        decisionTime: "2026-12-19T10:00:00.000Z",
        person: {
            firstName: "Ada",
            lastName: "Lovelace",
            dateOfBirth: "1815-12-10",
            idNumber: "X123",
        },
        document: { number: "P999", validUntil: "2030-01-01" },
    },
    technicalData: { ip: "203.0.113.9" },
});

describe("Veriff toKycEvent", () => {
    it("keeps ids, status and codes only, never the person or document", () => {
        const e = toKycEvent(decision("declined", 509));
        expect(e).toEqual({
            type: "decision.declined",
            userId: "u1",
            ref: "sess-1",
            refs: ["sess-1"],
            status: "rejected",
            error: "selfie_mismatch",
            providerCode: "509",
            occurredAt: new Date("2026-12-19T10:00:00.000Z"),
        });
        const text = JSON.stringify(e);
        for (const pii of [
            "Ada",
            "Lovelace",
            "1815",
            "X123",
            "P999",
            "203.0.113",
        ]) {
            expect(text).not.toContain(pii);
        }
    });

    it("maps each status by its string", () => {
        expect(toKycEvent(decision("approved"))?.status).toBe("verified");
        expect(
            toKycEvent(decision("resubmission_requested", 207))
        ).toMatchObject({
            status: "requires_input",
            error: "document_expired",
        });
        expect(toKycEvent(decision("review"))?.status).toBe("pending");
        expect(toKycEvent(decision("abandoned"))?.status).toBe("none");
        expect(toKycEvent(decision("expired"))?.status).toBe("none");
        expect(toKycEvent(decision("resubmission_requested", 1))?.error).toBe(
            "other"
        );
        expect(toKycEvent(decision("something_new"))).toBeNull();
    });

    it("a submitted event is pending; started is ignored", () => {
        const ev = (action: string) => ({
            id: "sess-1",
            attemptId: "a",
            feature: "selfid",
            code: 7002,
            action,
            vendorData: "u1",
        });
        expect(toKycEvent(ev("submitted"))?.status).toBe("pending");
        expect(toKycEvent(ev("started"))).toBeNull();
    });
});

describe("Veriff signatures and start", () => {
    const body = JSON.stringify(decision("approved"));
    const sig = createHmac("sha256", keys.sharedSecret)
        .update(body)
        .digest("hex");

    it("needs the HMAC of the raw body and our API key", async () => {
        kycSecrets.set("veriff", keys);
        const ok = await veriffAdapter.parseWebhook(
            new Headers({
                "x-auth-client": keys.apiKey,
                "x-hmac-signature": sig,
            }),
            body
        );
        expect(ok._unsafeUnwrap()?.status).toBe("verified");
        const otherClient = await veriffAdapter.parseWebhook(
            new Headers({
                "x-auth-client": "someone",
                "x-hmac-signature": sig,
            }),
            body
        );
        expect(otherClient.isErr()).toBe(true);
        const tampered = await veriffAdapter.parseWebhook(
            new Headers({
                "x-auth-client": keys.apiKey,
                "x-hmac-signature": sig,
            }),
            body.replace("approved", "declined")
        );
        expect(tampered.isErr()).toBe(true);
    });

    it("creates a session with only our user id", async () => {
        kycSecrets.set("veriff", keys);
        const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
            Response.json({
                status: "success",
                verification: {
                    id: "sess-2",
                    url: "https://alchemy.veriff.com/v/abc",
                },
            })
        );
        const s = await veriffAdapter.start({
            userId: "u1",
            resumeRef: "sess-1",
            returnUrl: "http://trader.test/kyc/return",
        });
        expect(s).toEqual({
            ref: "sess-2",
            url: "https://alchemy.veriff.com/v/abc",
        });
        const [url, init] = fetchSpy.mock.calls[0] ?? [];
        expect(String(url)).toBe("https://api-eu.veriff.com/v1/sessions");
        expect(new Headers(init?.headers).get("X-AUTH-CLIENT")).toBe(
            keys.apiKey
        );
        expect(JSON.parse(String(init?.body))).toEqual({
            verification: {
                callback: "http://trader.test/kyc/return",
                vendorData: "u1",
            },
        });
    });
});
