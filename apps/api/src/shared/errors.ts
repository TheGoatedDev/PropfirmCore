import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { Result } from "neverthrow";
import { httpDesc } from "./http.ts";
import { Problem, problemResponse } from "./problem.ts";

/**
 * Expected failures a service returns as `Err`. The key is the problem
 * `code`; the value is its status and default detail.
 */
const expected = {
    not_found: [404],
    forbidden: [403],
    bad_request: [422, "badRequest"],
    exists: [409, "exists"],
    last_admin: [409, httpDesc.lastAdmin],
    role_in_use: [409, httpDesc.roleInUse],
    in_use: [409],
    firm_id_immutable: [409, "id is immutable"],
    unknown_id: [422],
    kyc_required: [403, "kyc required"],
    not_pending: [409, "not pending"],
    not_approved: [409, "not approved"],
    already_paid: [409, "already paid"],
    not_funded: [409, "not funded"],
    not_active: [409, "Only an active trading account can be failed."],
    not_failed: [409, "Only a failed trading account can be reactivated."],
    frozen: [409, "Trading is frozen until the pending payout is decided."],
    uncoverable: [409, "uncoverable"],
    bridge_not_webhook: [409, "A Bridge key needs a webhook bridge."],
    amount_too_high: [422, "amount too high"],
    unknown_product: [422, "unknown product"],
    unknown_broker: [422, "unknown broker"],
    unknown_provider: [422, "unknown provider"],
    payment_not_verified: [400],
    idempotency_key_reused: [
        422,
        "This Idempotency-Key was used for a different request.",
    ],
    idempotency_key_in_use: [
        409,
        "A request with this Idempotency-Key is still running.",
    ],
    bridge_failed: [502, "bridge failed"],
    unknown_bridge: [500, "unknown bridge"],
    ingest_unavailable: [503],
} satisfies Record<string, [ContentfulStatusCode, string?]>;

export type AppError = keyof typeof expected;

/** An expected failure, optionally with a detail for this occurrence. */
export type AppFailure = AppError | { code: AppError; detail: string };

export function toProblem(failure: AppFailure): Problem {
    const code = typeof failure === "string" ? failure : failure.code;
    const [status, detail] = expected[code] as [ContentfulStatusCode, string?];
    return new Problem(
        status,
        code,
        typeof failure === "string" ? detail : failure.detail,
    );
}

/** The Ok value, or the Err as a problem+json response via app.onError. */
export function orProblem<T>(result: Result<T, AppFailure>): T {
    if (result.isErr()) throw toProblem(result.error);
    return result.value;
}

/** The failure as a problem+json response, for middleware outside onError. */
export function failureResponse(c: Context, failure: AppFailure): Response {
    const p = toProblem(failure);
    return problemResponse(c, p.status, p.code, p.detail);
}
