import type { KycError, KycStatus } from "@propfirmcore/contracts/kyc";
import { errAsync, okAsync } from "neverthrow";
import { z } from "zod";
import type { KycAdapter, KycEvent } from "@/modules/kyc/domain/kyc.port.ts";
import { hmacHex, sameHex } from "./hmac.ts";
import { kycKeysOf } from "./kyc-credentials.ts";

/** Tests point `apiUrl` at a stub. */
export const sumsubSettings = { apiUrl: "https://api.sumsub.com" };

/** Before the first webhook there is no applicant yet: the ref is our user id. */
const userRef = (userId: string) => `user:${userId}`;

const linkTtlSeconds = 30 * 60;

/** Only what we keep. The webhook carries no PII, but parse it as if it did. */
const webhookSchema = z.object({
    type: z.string(),
    applicantId: z.string().min(1),
    externalUserId: z.string().min(1).optional(),
    /** "2020-02-21 13:23:19.321", UTC. */
    createdAtMs: z.string().optional(),
    reviewResult: z
        .object({
            reviewAnswer: z.enum(["GREEN", "RED"]).optional(),
            reviewRejectType: z.enum(["RETRY", "FINAL"]).optional(),
            rejectLabels: z.array(z.string()).optional(),
        })
        .optional(),
});

const errorOfLabel: Record<string, KycError> = {
    UNSATISFACTORY_PHOTOS: "document_unreadable",
    LOW_QUALITY: "document_unreadable",
    BAD_PROOF_OF_IDENTITY: "document_unreadable",
    INCOMPLETE_DOCUMENT: "document_unreadable",
    SCREENSHOTS: "document_unreadable",
    BLACK_AND_WHITE: "document_unreadable",
    DOCUMENT_DAMAGED: "document_unreadable",
    DOCUMENT_PAGE_MISSING: "document_unreadable",
    FRONT_SIDE_MISSING: "document_unreadable",
    BACK_SIDE_MISSING: "document_unreadable",
    EXPIRATION_DATE: "document_expired",
    UNSUITABLE_DOCUMENT: "document_unsupported",
    ID_INVALID: "document_unsupported",
    NOT_DOCUMENT: "document_unsupported",
    NO_SUITABLE_DOCS: "document_unsupported",
    DIGITAL_DOCUMENT: "document_unsupported",
    SELFIE_MISMATCH: "selfie_mismatch",
    BAD_FACE_MATCHING: "selfie_mismatch",
    BAD_SELFIE: "selfie_mismatch",
    BAD_VIDEO_SELFIE: "selfie_mismatch",
};

function errorOf(labels: string[] | undefined): {
    error: KycError;
    code: string | null;
} {
    for (const l of labels ?? []) {
        const error = errorOfLabel[l];
        if (error) {
            return { error, code: l };
        }
    }
    return { error: "other", code: labels?.[0] ?? null };
}

function timeOf(createdAtMs: string | undefined): Date {
    const t = createdAtMs
        ? Date.parse(`${createdAtMs.replace(" ", "T")}Z`)
        : Number.NaN;
    return Number.isNaN(t) ? new Date() : new Date(t);
}

type Parsed = z.infer<typeof webhookSchema>;

function statusOf(w: Parsed): KycStatus | null {
    switch (w.type) {
        case "applicantPending":
        case "applicantOnHold":
            return "pending";
        case "applicantReset":
            return "none";
        case "applicantReviewed": {
            const r = w.reviewResult;
            if (r?.reviewAnswer === "GREEN") {
                return "verified";
            }
            if (r?.reviewAnswer === "RED") {
                return r.reviewRejectType === "FINAL"
                    ? "rejected"
                    : "requires_input";
            }
            return null;
        }
        default:
            return null;
    }
}

/** A verified Sumsub webhook body onto a KYC event; null when it is not ours to act on. */
export function toKycEvent(body: unknown): KycEvent | null {
    const parsed = webhookSchema.safeParse(body);
    if (!(parsed.success && parsed.data.externalUserId)) {
        return null;
    }
    const w = parsed.data;
    const status = statusOf(w);
    const userId = w.externalUserId;
    if (!(status && userId)) {
        return null;
    }
    const failed = status === "requires_input" || status === "rejected";
    const reason = failed ? errorOf(w.reviewResult?.rejectLabels) : null;
    return {
        type: w.type,
        userId,
        ref: w.applicantId,
        refs: [w.applicantId, userRef(userId)],
        status,
        error: reason?.error ?? null,
        providerCode: reason?.code ?? null,
        occurredAt: timeOf(w.createdAtMs),
    };
}

/** Sumsub request signature: HMAC-SHA256 of ts + METHOD + path?query + body. */
export function signRequest(
    secretKey: string,
    ts: number,
    method: string,
    pathWithQuery: string,
    body = ""
): string {
    return hmacHex(
        "sha256",
        secretKey,
        `${ts}${method.toUpperCase()}${pathWithQuery}${body}`
    );
}

const digestAlgs = {
    HMAC_SHA256_HEX: "sha256",
    HMAC_SHA512_HEX: "sha512",
} as const;

export const sumsubAdapter: KycAdapter = {
    provider: "sumsub",

    async start({ userId, resumeRef, returnUrl }) {
        const k = kycKeysOf("sumsub");
        if (!k) {
            throw new Error("Sumsub KYC keys are not set");
        }
        const path = "/resources/sdkIntegrations/levels/-/websdkLink";
        const body = JSON.stringify({
            levelName: k.levelName,
            userId,
            ttlInSecs: linkTtlSeconds,
            redirect: { successUrl: returnUrl, rejectUrl: returnUrl },
        });
        const ts = Math.floor(Date.now() / 1000);
        const res = await fetch(`${sumsubSettings.apiUrl}${path}`, {
            method: "POST",
            headers: {
                accept: "application/json",
                "content-type": "application/json",
                "X-App-Token": k.appToken,
                "X-App-Access-Ts": String(ts),
                "X-App-Access-Sig": signRequest(
                    k.secretKey,
                    ts,
                    "POST",
                    path,
                    body
                ),
            },
            body,
        });
        if (!res.ok) {
            throw new Error(`Sumsub link failed with ${res.status}`);
        }
        const { url } = z.object({ url: z.url() }).parse(await res.json());
        // Sumsub keeps one applicant per user id: a retry resumes it.
        return { ref: resumeRef ?? userRef(userId), url };
    },

    parseWebhook(headers, body) {
        const k = kycKeysOf("sumsub");
        const alg =
            digestAlgs[
                (headers.get("x-payload-digest-alg") ??
                    "HMAC_SHA256_HEX") as keyof typeof digestAlgs
            ];
        if (!(k && alg)) {
            return errAsync("kyc_webhook_unverified" as const);
        }
        const expected = hmacHex(alg, k.webhookSecret, body);
        if (!sameHex(expected, headers.get("x-payload-digest"))) {
            return errAsync("kyc_webhook_unverified" as const);
        }
        try {
            return okAsync(toKycEvent(JSON.parse(body)));
        } catch {
            return okAsync(null);
        }
    },

    dashboardUrl(ref) {
        // shortcut: pattern from Sumsub's cockpit, not in their docs; check it against a real link.
        return ref.startsWith("user:")
            ? null
            : `https://cockpit.sumsub.com/checkus#/applicant/${encodeURIComponent(ref)}/basicInfo`;
    },
};
