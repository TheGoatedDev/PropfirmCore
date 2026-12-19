import type {
    KycCredentialProvider,
    KycError,
    KycStatus,
} from "@propfirmcore/contracts/kyc";
import type { ResultAsync } from "neverthrow";

export interface StartKyc {
    /** The User's open session with this provider, to resume instead of starting over. */
    resumeRef: string | null;
    /** Where the provider sends the trader back. */
    returnUrl: string;
    userId: string;
}

export interface KycSession {
    /** Stored on the User; webhooks must match it. */
    ref: string;
    /** Hosted page. Single use: never stored or logged. */
    url: string;
}

/** A signed provider event, reduced to what we keep. No PII. */
export interface KycEvent {
    error: KycError | null;
    /** Provider's own time for the event. */
    occurredAt: Date;
    /** Raw provider code we mapped from, for the wide event only. */
    providerCode: string | null;
    /** The ref to store once this event applies (Sumsub: the applicant id). */
    ref: string;
    /** Refs this event may match on the User (Sumsub: applicant id or our user id). */
    refs: string[];
    /** Didit `Kyc Expired`: the one event that may leave `verified`. */
    reopens?: boolean;
    status: KycStatus;
    /** Provider event name, for the wide event. */
    type: string;
    userId: string;
}

export type KycWebhookError = "kyc_webhook_unverified";

export interface KycAdapter {
    /** Admin link to the provider's record, when the provider documents one. */
    dashboardUrl: (ref: string) => string | null;
    /** Signed webhook to a KYC event; `null` for events we do not act on. */
    parseWebhook: (
        headers: Headers,
        body: string,
        /** Epoch ms; tests pass it for providers that check freshness. */
        now?: number
    ) => ResultAsync<KycEvent | null, KycWebhookError>;
    provider: KycCredentialProvider;
    start: (input: StartKyc) => Promise<KycSession>;
}
