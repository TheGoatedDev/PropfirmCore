import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { Result } from "neverthrow";
import { httpDesc } from "./http.ts";
import { Problem, problemResponse } from "./problem.ts";

/**
 * Expected failures a service returns as `Err`. The key is the problem
 * `code`; the value is its status, default detail and, for a 422, the body
 * field it is about (sent as `errors[]`).
 */
const expected = {
    not_found: [404],
    forbidden: [403],
    unknown_role: [422, "No Role has this name.", "role"],
    exists: [409, "exists"],
    last_admin: [409, httpDesc.lastAdmin],
    role_in_use: [409, httpDesc.roleInUse],
    in_use: [409],
    firm_id_immutable: [409, "id is immutable"],
    unknown_id: [422],
    kyc_required: [403, "Identity verification (KYC) is needed first."],
    kyc_off: [409, "KYC is off for this Firm."],
    kyc_manual: [409, "This Firm verifies identity by hand. Contact support."],
    kyc_done: [409, "Already verified."],
    kyc_rejected: [409, "Verification was rejected. Contact support."],
    kyc_pending: [409, "Your documents are being checked."],
    kyc_unavailable: [
        502,
        "The identity provider could not start a check. Try again later.",
    ],
    // The KYC provider's signature did not check out.
    kyc_webhook_unverified: [401],
    kyc_credentials_missing: [
        422,
        "Set this provider's keys before the Firm switches to it.",
        "modules.kyc.provider",
    ],
    not_pending: [409, "not pending"],
    not_approved: [409, "not approved"],
    already_paid: [409, "already paid"],
    nothing_payable: [409, "The Affiliate has nothing payable."],
    not_funded: [409, "not funded"],
    not_active: [409, "Only an active trading account can be failed."],
    not_failed: [409, "Only a failed trading account can be reactivated."],
    frozen: [409, "Trading is frozen until the pending payout is decided."],
    uncoverable: [409, "uncoverable"],
    bridge_not_webhook: [409, "A Bridge key needs a webhook bridge."],
    amount_too_high: [422, "amount too high", "amount"],
    unknown_product: [422, "unknown product", "productId"],
    unknown_broker: [422, "unknown broker", "brokerId"],
    unknown_provider: [422, "unknown provider", "provider"],
    checkout_credentials_missing: [
        422,
        "Set this provider's keys before the Firm switches to it.",
        "checkout.provider",
    ],
    rail_credentials_missing: [
        422,
        "Set this rail's credentials before the Firm switches to it.",
        "payout.rails",
    ],
    // The signature or proof did not check out.
    payment_not_verified: [401],
    idempotency_key_reused: [
        422,
        "This Idempotency-Key was used for a different request.",
    ],
    idempotency_key_in_use: [
        409,
        "A request with this Idempotency-Key is still running.",
    ],
    refund_not_allowed: [
        409,
        "Only a paid payment whose account is still in evaluation, with no payouts, can be refunded.",
    ],
    payment_disputed: [
        409,
        "The payment for this account is disputed; payouts wait until the dispute closes.",
    ],
    refund_failed: [502, "The checkout provider refused the refund."],
    checkout_unavailable: [
        502,
        "The checkout provider could not start a payment. Try again later.",
    ],
    bridge_failed: [502, "bridge failed"],
    unknown_bridge: [500, "unknown bridge"],
    ingest_unavailable: [503],
    destinations_unavailable: [
        503,
        "Payout destinations need SMTP_URL and DATA_ENCRYPTION_KEY on the server.",
    ],
    mail_failed: [502, "The confirmation email could not be sent. Try again."],
    payout_sending: [
        409,
        "The rail is sending this payout. Wait for it to report; a failure puts it back to approved.",
    ],
    rail_not_ready: [
        409,
        "This destination's rail has no credentials, or DATA_ENCRYPTION_KEY is not set.",
    ],
    rail_refused: [502, "The rail refused the payout. It is back to approved."],
    destination_refused: [
        422,
        "The payout rail did not accept this account. Check the details.",
    ],
    destination_not_usable: [
        409,
        "Pick a confirmed payout destination that is past its hold.",
    ],
    invalid_token: [
        404,
        "This confirmation link is invalid or has expired. Add the destination again.",
    ],
} satisfies Record<string, [ContentfulStatusCode, string?, string?]>;

export type AppError = keyof typeof expected;

/** Status and default detail of a service error code, for its problem page. */
export function describeError(
    code: string
): { status: number; detail?: string } | undefined {
    const entry = (expected as Record<string, [number, string?, string?]>)[
        code
    ];
    return entry && { status: entry[0], detail: entry[1] };
}

interface FieldError {
    message: string;
    path: string;
}

/** An expected failure, optionally with a detail (and 422 errors) of its own. */
export type AppFailure =
    | AppError
    | { code: AppError; detail: string; errors?: FieldError[] };

export function toProblem(failure: AppFailure): Problem {
    const code = typeof failure === "string" ? failure : failure.code;
    const [status, fallback, path] = expected[code] as [
        ContentfulStatusCode,
        string?,
        string?,
    ];
    const detail = typeof failure === "string" ? fallback : failure.detail;
    const errors =
        (typeof failure === "string" ? undefined : failure.errors) ??
        (path ? [{ path, message: detail ?? code }] : undefined);
    return new Problem(status, code, detail, errors);
}

/** The Ok value, or the Err as a problem+json response via app.onError. */
export function orProblem<T>(result: Result<T, AppFailure>): T {
    if (result.isErr()) {
        throw toProblem(result.error);
    }
    return result.value;
}

/** The failure as a problem+json response, for middleware outside onError. */
export function failureResponse(c: Context, failure: AppFailure): Response {
    const p = toProblem(failure);
    return problemResponse(c, p.status, p.code, p.detail);
}
