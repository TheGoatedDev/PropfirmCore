import type { KycError, KycStatus } from "@propfirmcore/contracts/kyc";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import type Stripe from "stripe";
import { stripeClient } from "@/modules/checkout/infrastructure/stripe-checkout.ts";
import type { KycAdapter, KycEvent } from "@/modules/kyc/domain/kyc.port.ts";
import { kycKeysOf } from "./kyc-credentials.ts";

const statusOf: Partial<Record<Stripe.Event.Type, KycStatus>> = {
    "identity.verification_session.processing": "pending",
    "identity.verification_session.requires_input": "requires_input",
    "identity.verification_session.verified": "verified",
    "identity.verification_session.canceled": "none",
};

const errorOf: Record<string, KycError> = {
    document_expired: "document_expired",
    document_type_not_supported: "document_unsupported",
    document_type_not_allowed: "document_unsupported",
    document_unverified_other: "document_unreadable",
    selfie_face_mismatch: "selfie_mismatch",
    selfie_document_missing_photo: "selfie_mismatch",
};

/** A verified Stripe event onto a KYC event; null when it is not ours to act on. */
export function toKycEvent(e: Stripe.Event): KycEvent | null {
    const status = statusOf[e.type];
    if (!status) {
        return null;
    }
    // Never `expand`: the session then carries no verified outputs (PII).
    const s = e.data.object as Stripe.Identity.VerificationSession;
    const userId = s.metadata?.userId ?? s.client_reference_id;
    if (!userId) {
        return null;
    }
    const code = s.last_error?.code ?? null;
    return {
        type: e.type,
        userId,
        ref: s.id,
        refs: [s.id],
        status,
        error:
            status === "requires_input"
                ? ((code && errorOf[code]) ?? "other")
                : null,
        providerCode: code,
        occurredAt: new Date(e.created * 1000),
    };
}

function client() {
    const k = kycKeysOf("stripe");
    return k ? { stripe: stripeClient(k.secretKey), k } : null;
}

export const stripeIdentityAdapter: KycAdapter = {
    provider: "stripe",

    async start({ userId, resumeRef, returnUrl }) {
        const c = client();
        if (!c) {
            throw new Error("Stripe KYC keys are not set");
        }
        const sessions = c.stripe.identity.verificationSessions;
        // Stripe's advice: retry on the same session, which hands out a fresh url.
        if (resumeRef) {
            const open = await sessions.retrieve(resumeRef);
            if (open.status === "requires_input" && open.url) {
                return { ref: open.id, url: open.url };
            }
        }
        const s = await sessions.create({
            type: "document",
            options: {
                document: {
                    require_matching_selfie: true,
                    require_live_capture: true,
                },
            },
            client_reference_id: userId,
            metadata: { userId },
            return_url: returnUrl,
        });
        if (!s.url) {
            throw new Error("Stripe returned no verification url");
        }
        return { ref: s.id, url: s.url };
    },

    parseWebhook(headers, body) {
        const c = client();
        const signature = headers.get("stripe-signature");
        if (!(c && signature)) {
            return errAsync("kyc_webhook_unverified" as const);
        }
        return ResultAsync.fromPromise(
            c.stripe.webhooks.constructEventAsync(
                body,
                signature,
                c.k.webhookSecret
            ),
            () => "kyc_webhook_unverified" as const
        ).andThen((e) => okAsync(toKycEvent(e)));
    },

    dashboardUrl(ref) {
        const k = kycKeysOf("stripe");
        const test = k && !k.secretKey.includes("_live_") ? "/test" : "";
        return `https://dashboard.stripe.com${test}/identity/verification-sessions/${encodeURIComponent(ref)}`;
    },
};
