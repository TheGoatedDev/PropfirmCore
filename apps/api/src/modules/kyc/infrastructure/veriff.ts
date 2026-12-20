import type { KycError, KycStatus } from "@propfirmcore/contracts/kyc";
import { errAsync, okAsync } from "neverthrow";
import { z } from "zod";
import type { KycAdapter, KycEvent } from "@/modules/kyc/domain/kyc.port.ts";
import { hmacHex, sameHex } from "./hmac.ts";
import { kycKeysOf } from "./kyc-credentials.ts";

/**
 * Only what we keep. The decision webhook also carries the person, the
 * document and the IP: they are never parsed, stored or logged.
 */
const decisionSchema = z.object({
    verification: z.object({
        id: z.string().min(1),
        status: z.string(),
        reasonCode: z.number().nullish(),
        vendorData: z.string().nullish(),
        decisionTime: z.string().nullish(),
        acceptanceTime: z.string().nullish(),
    }),
});

/** Event webhooks: the trader started or submitted the flow. No decision. */
const eventSchema = z.object({
    id: z.string().min(1),
    action: z.string(),
    vendorData: z.string().nullish(),
});

const statusOf: Record<string, KycStatus> = {
    approved: "verified",
    resubmission_requested: "requires_input",
    declined: "rejected",
    review: "pending",
    expired: "none",
    abandoned: "none",
};

const reasons: [KycError, number[]][] = [
    ["document_unreadable", [203, 204, 211, 212, 213, 215, 216, 557, 685, 686]],
    ["document_expired", [207, 511, 620]],
    ["document_unsupported", [206, 510, 551, 571, 602, 647, 695]],
    ["selfie_mismatch", [103, 120, 509, 581]],
];
const errorOfCode = new Map(
    reasons.flatMap(([error, codes]) => codes.map((c) => [c, error] as const))
);

function timeOf(...iso: (string | null | undefined)[]): Date {
    for (const t of iso) {
        const ms = t ? Date.parse(t) : Number.NaN;
        if (!Number.isNaN(ms)) {
            return new Date(ms);
        }
    }
    return new Date();
}

/** A verified Veriff webhook body onto a KYC event; null when it is not ours to act on. */
export function toKycEvent(body: unknown): KycEvent | null {
    const decision = decisionSchema.safeParse(body);
    if (decision.success) {
        const v = decision.data.verification;
        // Drive from the status string: Veriff's codes overlap for abandoned.
        const status = statusOf[v.status];
        if (!(status && v.vendorData)) {
            return null;
        }
        const failed = status === "requires_input" || status === "rejected";
        const code = v.reasonCode ?? null;
        return {
            type: `decision.${v.status}`,
            userId: v.vendorData,
            ref: v.id,
            refs: [v.id],
            status,
            error: failed
                ? ((code === null ? undefined : errorOfCode.get(code)) ??
                  "other")
                : null,
            providerCode: code === null ? null : String(code),
            occurredAt: timeOf(v.decisionTime, v.acceptanceTime),
        };
    }
    const ev = eventSchema.safeParse(body);
    if (ev.success && ev.data.action === "submitted" && ev.data.vendorData) {
        return {
            type: "event.submitted",
            userId: ev.data.vendorData,
            ref: ev.data.id,
            refs: [ev.data.id],
            status: "pending",
            error: null,
            providerCode: null,
            occurredAt: new Date(),
        };
    }
    return null;
}

export const veriffAdapter: KycAdapter = {
    provider: "veriff",

    async start({ userId, returnUrl }) {
        const k = kycKeysOf("veriff");
        if (!k) {
            throw new Error("Veriff KYC keys are not set");
        }
        // shortcut: always a new session; Veriff has no call that hands back a resumable url.
        // The old session's late decisions no longer match the ref.
        const res = await fetch(new URL("/v1/sessions", k.baseUrl), {
            method: "POST",
            headers: {
                "content-type": "application/json",
                "X-AUTH-CLIENT": k.apiKey,
            },
            // No `person`: we send Veriff no PII.
            body: JSON.stringify({
                verification: { callback: returnUrl, vendorData: userId },
            }),
        });
        if (!res.ok) {
            throw new Error(`Veriff session failed with ${res.status}`);
        }
        const { verification } = z
            .object({
                verification: z.object({ id: z.string(), url: z.url() }),
            })
            .parse(await res.json());
        return { ref: verification.id, url: verification.url };
    },

    parseWebhook(headers, body) {
        const k = kycKeysOf("veriff");
        if (!k || headers.get("x-auth-client") !== k.apiKey) {
            return errAsync("kyc_webhook_unverified" as const);
        }
        const expected = hmacHex("sha256", k.sharedSecret, body);
        if (!sameHex(expected, headers.get("x-hmac-signature"))) {
            return errAsync("kyc_webhook_unverified" as const);
        }
        try {
            return okAsync(toKycEvent(JSON.parse(body)));
        } catch {
            return okAsync(null);
        }
    },

    // Veriff documents no link to one session; admins search by the ref.
    dashboardUrl: () => null,
};
