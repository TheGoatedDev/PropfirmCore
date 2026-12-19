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

/** A rail's report on one attempt, from a callback or a status poll. */
export interface RailEvent {
    /** Unique per delivery the rail makes; retries reuse it. */
    eventId: string;
    key: string;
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
    send: (input: RailSend) => ResultAsync<{ ref: string | null }, SendError>;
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
