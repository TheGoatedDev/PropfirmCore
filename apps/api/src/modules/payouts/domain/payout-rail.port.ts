import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type {
    DestinationDetails,
    PayoutRail,
} from "@propfirmcore/contracts/payouts";
import type { ResultAsync } from "neverthrow";

/** One send: a payout attempt, keyed `<payoutId>:<attempt>` at the rail. */
export interface RailSend {
    /** Major units of `currency`. */
    amount: number;
    attempt: number;
    currency: string;
    destination: DestinationDetails;
    /** The rail's own id for the destination, such as a Wise recipient id. */
    destinationRef: string | null;
    firm: FirmConfig;
    key: string;
    payoutId: string;
    secret: Record<string, string>;
}

/**
 * `refused`: the rail said no for certain (bad request, no balance); the
 * attempt failed. `unknown`: no clear answer (timeout, 5xx); the payout
 * stays sending and reconcile asks later. Never guess `refused` on doubt,
 * or a second attempt could pay twice.
 */
export interface SendError {
    detail: string;
    kind: "refused" | "unknown";
}

export type RailOutcome = "sent" | "failed";

/** Minor units: `fee` of the payout currency, `received` of `currency`. */
export interface RailQuote {
    currency: string;
    fee: number;
    received: number;
}

/** A rail's report on one attempt, from a callback or a status poll. */
export interface RailEvent {
    /** Unique per event the rail sends; retries reuse it. */
    eventId: string;
    /** Our attempt key; null when the rail names only its own `ref`. */
    key: string | null;
    outcome: RailOutcome;
    /** The transfer's id or tx hash, when the rail gives one. */
    ref?: string;
}

export interface PayoutRailAdapter {
    id: PayoutRail;
    /** Signed callback to an event; `null` for events we ignore. */
    parseWebhook: (
        headers: Headers,
        body: string,
        secret: Record<string, string>
    ) => ResultAsync<RailEvent | null, "not_verified">;
    /**
     * Registers a destination at the rail (a Wise recipient). Returns its
     * id, stored as the destination's providerRef. Rails without one omit it.
     */
    prepare?: (input: {
        destination: DestinationDetails;
        secret: Record<string, string>;
    }) => ResultAsync<string, SendError>;
    /** The fee and what arrives, for a rail that charges per send. */
    quote?: (
        input: Omit<RailSend, "attempt" | "key" | "payoutId">
    ) => ResultAsync<RailQuote, SendError>;
    /** `destinationRef` is set when send had to prepare the destination. */
    send: (
        input: RailSend
    ) => ResultAsync<
        { destinationRef?: string; ref: string | null },
        SendError
    >;
    /** `pending` while the rail has no final answer. */
    status: (input: {
        firm: FirmConfig;
        key: string;
        ref: string | null;
        secret: Record<string, string>;
    }) => ResultAsync<RailOutcome | "pending", SendError>;
}

export const attemptKey = (payoutId: string, attempt: number) =>
    `${payoutId}:${attempt}`;

export function parseAttemptKey(
    key: string
): { payoutId: string; attempt: number } | null {
    const at = key.lastIndexOf(":");
    const attempt = Number(key.slice(at + 1));
    if (at <= 0 || !Number.isInteger(attempt) || attempt < 1) {
        return null;
    }
    return { payoutId: key.slice(0, at), attempt };
}

/**
 * What a rail report does to a payout (payouts.qnt `report`): only the
 * current attempt of a sending payout moves; anything else is a no-op.
 */
export function railTransition(
    payout: { status: string; attempt: number },
    report: { attempt: number; outcome: RailOutcome }
): "paid" | "approved" | null {
    if (payout.status !== "sending" || payout.attempt !== report.attempt) {
        return null;
    }
    return report.outcome === "sent" ? "paid" : "approved";
}
