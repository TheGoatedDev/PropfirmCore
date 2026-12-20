import type { KycError, KycStatus } from "@propfirmcore/contracts/kyc";
import { errAsync, okAsync } from "neverthrow";
import { z } from "zod";
import type { KycAdapter, KycEvent } from "@/modules/kyc/domain/kyc.port.ts";
import { hmacHex, sameHex } from "./hmac.ts";
import { kycKeysOf } from "./kyc-credentials.ts";

/** Tests point `apiUrl` at a stub. */
export const diditSettings = { apiUrl: "https://verification.didit.me" };

/** Didit rejects signatures older than this; so do we. */
const maxSkewSeconds = 300;

/**
 * Only what we keep. `decision` holds names, dates of birth, document
 * numbers and image urls: we read nothing from it but `risk` codes.
 */
const webhookSchema = z.object({
    session_id: z.string().min(1),
    status: z.string(),
    webhook_type: z.string().optional(),
    vendor_data: z.string().nullish(),
    created_at: z.number().optional(),
    timestamp: z.number().optional(),
    decision: z.unknown().optional(),
});

const statusOf: Record<string, KycStatus> = {
    "In Progress": "pending",
    "In Review": "pending",
    "Awaiting User": "pending",
    Approved: "verified",
    Resubmitted: "requires_input",
    Declined: "rejected",
    Expired: "none",
    Abandoned: "none",
    // Approved earlier, and the document has since expired.
    "Kyc Expired": "requires_input",
};

/** In order of what the trader should fix first. */
const reasons: [KycError, string[]][] = [
    ["document_expired", ["DOCUMENT_EXPIRED"]],
    [
        "document_unsupported",
        [
            "DOCUMENT_NOT_SUPPORTED_FOR_APPLICATION",
            "COULD_NOT_DETECT_DOCUMENT_TYPE",
        ],
    ],
    [
        "selfie_mismatch",
        [
            "LOW_FACE_MATCH_SIMILARITY",
            "FACE_MATCH_NOT_COMPUTED",
            "NO_FACE_IN_SELFIE",
            "NO_REFERENCE_IMAGE",
            "LOW_FRONT_CAMERA_FACE_MATCH_SIMILARITY",
        ],
    ],
    [
        "document_unreadable",
        [
            "COULD_NOT_RECOGNIZE_DOCUMENT",
            "IMAGE_TOO_BLURRY",
            "IMAGE_TOO_DARK",
            "IMAGE_TOO_BRIGHT",
            "DOCUMENT_NOT_FULLY_VISIBLE",
            "IMAGE_QUALITY_TOO_LOW",
            "IMAGE_RESOLUTION_TOO_LOW",
            "MRZ_NOT_DETECTED",
            "MRZ_VALIDATION_FAILED",
            "DOCUMENT_NUMBER_NOT_DETECTED",
        ],
    ],
];

/** Every `risk` code in the decision, wherever its warnings sit. Nothing else. */
function riskCodes(node: unknown, out: string[] = []): string[] {
    if (Array.isArray(node)) {
        for (const n of node) {
            riskCodes(n, out);
        }
    } else if (node && typeof node === "object") {
        for (const [k, v] of Object.entries(node)) {
            if (k === "risk" && typeof v === "string") {
                out.push(v);
            } else {
                riskCodes(v, out);
            }
        }
    }
    return out;
}

function errorOf(decision: unknown): { error: KycError; code: string | null } {
    const codes = riskCodes(decision);
    for (const [error, known] of reasons) {
        const code = codes.find((c) => known.includes(c));
        if (code) {
            return { error, code };
        }
    }
    return { error: "other", code: codes[0] ?? null };
}

/** A verified Didit webhook body onto a KYC event; null when it is not ours to act on. */
export function toKycEvent(body: unknown): KycEvent | null {
    const parsed = webhookSchema.safeParse(body);
    if (!parsed.success) {
        return null;
    }
    const w = parsed.data;
    const status = statusOf[w.status];
    if (!(status && w.vendor_data)) {
        return null;
    }
    const expired = w.status === "Kyc Expired";
    const failed = status === "requires_input" || status === "rejected";
    let reason: { error: KycError; code: string | null } | null = null;
    if (expired) {
        reason = { error: "document_expired", code: "KYC_EXPIRED" };
    } else if (failed) {
        reason = errorOf(w.decision);
    }
    const seconds = w.created_at ?? w.timestamp;
    return {
        type: w.status,
        userId: w.vendor_data,
        ref: w.session_id,
        refs: [w.session_id],
        status,
        reopens: expired,
        error: reason?.error ?? null,
        providerCode: reason?.code ?? null,
        occurredAt: seconds ? new Date(seconds * 1000) : new Date(),
    };
}

export const diditAdapter: KycAdapter = {
    provider: "didit",

    async start({ userId, returnUrl }) {
        const k = kycKeysOf("didit");
        if (!k) {
            throw new Error("Didit KYC keys are not set");
        }
        // Didit hands back the open session for the same vendor_data, so a retry resumes it.
        const res = await fetch(`${diditSettings.apiUrl}/v3/session/`, {
            method: "POST",
            headers: {
                "content-type": "application/json",
                "x-api-key": k.apiKey,
            },
            body: JSON.stringify({
                workflow_id: k.workflowId,
                vendor_data: userId,
                callback: returnUrl,
            }),
        });
        if (!res.ok) {
            throw new Error(`Didit session failed with ${res.status}`);
        }
        const s = z
            .object({ session_id: z.string(), url: z.url() })
            .parse(await res.json());
        return { ref: s.session_id, url: s.url };
    },

    parseWebhook(headers, body, now = Date.now()) {
        const k = kycKeysOf("didit");
        const ts = Number(headers.get("x-timestamp"));
        if (
            !(k && Number.isFinite(ts)) ||
            Math.abs(now / 1000 - ts) > maxSkewSeconds
        ) {
            return errAsync("kyc_webhook_unverified" as const);
        }
        const expected = hmacHex("sha256", k.webhookSecret, body);
        // During a rotation Didit also signs with the previous secret; ours may be either.
        const signed =
            sameHex(expected, headers.get("x-signature")) ||
            sameHex(expected, headers.get("x-signature-previous"));
        if (!signed) {
            return errAsync("kyc_webhook_unverified" as const);
        }
        try {
            return okAsync(toKycEvent(JSON.parse(body)));
        } catch {
            return okAsync(null);
        }
    },

    // Didit documents no link to one session; admins search by the ref.
    dashboardUrl: () => null,
};
