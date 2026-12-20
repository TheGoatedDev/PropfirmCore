import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { diditAdapter, toKycEvent } from "./didit.ts";
import { kycSecrets } from "./kyc-credentials.ts";

const keys = {
    apiKey: "didit-api-key",
    webhookSecret: "didit-webhook-secret",
    workflowId: "11111111-2222-4333-8444-555555555555",
};

afterEach(() => {
    kycSecrets.delete("didit");
    vi.restoreAllMocks();
});

/** A webhook as Didit sends it, PII included. */
const hook = (status: string, warnings: { risk: string }[] = []) => ({
    event_id: "e1",
    webhook_type: "status.updated",
    session_id: "sess-1",
    status,
    vendor_data: "u1",
    created_at: 1_766_138_400,
    decision: {
        id_verification: {
            first_name: "Ada",
            last_name: "Lovelace",
            date_of_birth: "1815-12-10",
            document_number: "P999",
            front_image: "https://didit.example/front.jpg?sig=x",
            warnings: warnings.map((w) => ({
                feature: "ID",
                log_type: "error",
                ...w,
            })),
        },
    },
});

describe("Didit toKycEvent", () => {
    it("keeps ids, status and risk codes only", () => {
        const e = toKycEvent(
            hook("Declined", [
                { risk: "IMAGE_TOO_BLURRY" },
                { risk: "DOCUMENT_EXPIRED" },
            ])
        );
        expect(e).toEqual({
            type: "Declined",
            userId: "u1",
            ref: "sess-1",
            refs: ["sess-1"],
            status: "rejected",
            reopens: false,
            error: "document_expired",
            providerCode: "DOCUMENT_EXPIRED",
            occurredAt: new Date(1_766_138_400_000),
        });
        const text = JSON.stringify(e);
        for (const pii of ["Ada", "Lovelace", "1815", "P999", "front.jpg"]) {
            expect(text).not.toContain(pii);
        }
    });

    it("maps statuses; Kyc Expired reopens with document_expired", () => {
        expect(toKycEvent(hook("Approved"))?.status).toBe("verified");
        expect(toKycEvent(hook("In Review"))?.status).toBe("pending");
        expect(toKycEvent(hook("Abandoned"))?.status).toBe("none");
        expect(
            toKycEvent(
                hook("Resubmitted", [{ risk: "LOW_FACE_MATCH_SIMILARITY" }])
            )
        ).toMatchObject({ status: "requires_input", error: "selfie_mismatch" });
        expect(toKycEvent(hook("Kyc Expired"))).toMatchObject({
            status: "requires_input",
            reopens: true,
            error: "document_expired",
        });
        expect(toKycEvent(hook("Not Started"))).toBeNull();
    });
});

describe("Didit signatures and start", () => {
    const body = JSON.stringify(hook("Approved"));
    const sig = (secret: string) =>
        createHmac("sha256", secret).update(body).digest("hex");
    const now = 1_766_138_400_000;
    const at = (seconds: number) => String(seconds);

    it("needs a fresh timestamp and the raw-body HMAC (current or previous header)", async () => {
        kycSecrets.set("didit", keys);
        const ts = at(now / 1000);
        const ok = await diditAdapter.parseWebhook(
            new Headers({
                "x-signature": sig(keys.webhookSecret),
                "x-timestamp": ts,
            }),
            body,
            now
        );
        expect(ok._unsafeUnwrap()?.status).toBe("verified");
        const rotated = await diditAdapter.parseWebhook(
            new Headers({
                "x-signature": sig("the-new-secret"),
                "x-signature-previous": sig(keys.webhookSecret),
                "x-timestamp": ts,
            }),
            body,
            now
        );
        expect(rotated.isOk()).toBe(true);
        const stale = await diditAdapter.parseWebhook(
            new Headers({
                "x-signature": sig(keys.webhookSecret),
                "x-timestamp": at(now / 1000 - 301),
            }),
            body,
            now
        );
        expect(stale.isErr()).toBe(true);
        const wrong = await diditAdapter.parseWebhook(
            new Headers({ "x-signature": sig("nope"), "x-timestamp": ts }),
            body,
            now
        );
        expect(wrong.isErr()).toBe(true);
    });

    it("opens a session for the workflow with only our user id", async () => {
        kycSecrets.set("didit", keys);
        const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
            Response.json(
                {
                    session_id: "sess-9",
                    url: "https://verify.didit.me/session/tok",
                    status: "Not Started",
                },
                { status: 201 }
            )
        );
        const s = await diditAdapter.start({
            userId: "u1",
            resumeRef: null,
            returnUrl: "http://trader.test/kyc/return",
        });
        expect(s).toEqual({
            ref: "sess-9",
            url: "https://verify.didit.me/session/tok",
        });
        const [url, init] = fetchSpy.mock.calls[0] ?? [];
        expect(String(url)).toBe("https://verification.didit.me/v3/session/");
        expect(new Headers(init?.headers).get("x-api-key")).toBe(keys.apiKey);
        expect(JSON.parse(String(init?.body))).toEqual({
            workflow_id: keys.workflowId,
            vendor_data: "u1",
            callback: "http://trader.test/kyc/return",
        });
    });
});
