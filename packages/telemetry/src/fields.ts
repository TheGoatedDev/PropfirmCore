/**
 * Every wide-event field and its type. `event.set()` accepts only these.
 * Add a key here in the same change that sets it; search for an existing
 * key with the same meaning first. Never rename or retype a key in production.
 *
 * Privacy: IDs only. No email, name, body, token, key or header value
 * outside the allowlist (user-agent, content-type, content-length).
 */
export interface EventFields {
    // Request (semconv http.* comes from @hono/otel)
    "app.request.id": string;
    "app.api.operation_id": string;
    "app.slo.class": "interactive" | "standard" | "heavy";

    // Identity
    "user.id": string;
    "app.auth.method": "session" | "api_key";
    "app.api_key.id": string;
    "app.user.role": string;
    /** ISO 8601 UTC. */
    "app.user.created_at": string;

    // Client link (untrusted headers; never used for auth)
    "app.posthog.session_id": string;
    "app.posthog.distinct_id": string;
    "app.client.version": string;
    "app.client.platform": string;

    // Outcome
    "error.type": string;
    "app.error.code": string;
    /** The request ran past the server's limit and got a 504. */
    "app.timeout": boolean;

    // Web server (Start): one event per page or server-fn request
    /** Where the sign-in guard sent the visitor (the redirect Location path). */
    "app.guard.redirect": string;
    /** The server's in-memory Firm brand cache. */
    "app.brand.cache": "hit" | "miss" | "error";

    // Rollups (written by RollupSpanProcessor)
    "app.db.query_count": number;
    "app.db.duration_ms": number;
    "app.http_client.call_count": number;
    "app.http_client.duration_ms": number;

    // Job run
    "app.job.name": string;
    "app.job.id": string;
    "app.job.attempt": number;
    "app.job.will_retry": boolean;
    /** Since the first enqueue; the same on every redelivery. */
    "app.job.age_ms": number;
    /** Enqueue to the start of the first run; set on attempt 1 only. */
    "app.job.queue_delay_ms": number;
    "app.job.deadline_ms": number;

    // Webhook delivery attempt (one event each)
    "app.webhook.id": string;
    "app.webhook.event_type": string;
    /** The Broker whose bridge endpoint this is. */
    "app.webhook.endpoint_id": string;
    "app.webhook.attempt": number;
    "app.webhook.will_retry": boolean;
    "app.webhook.response_status": number;
    /** Since the delivery's first attempt. */
    "app.webhook.age_ms": number;

    // Business
    "app.broker.id": string;
    "app.trading_account.id": string;
    "app.trading_account.status": string;
    "app.trading_account.phase_index": number;
    "app.trading_account.status_changed": boolean;
    "app.trading_account.breach_count": number;
    "app.trading_account.close_count": number;
    "app.product.id": string;
    "app.payment.id": string;
    "app.payment.status": string;
    "app.payout.id": string;
    "app.payout.status": string;
    "app.payout.reason": string;
    "app.ingest.kind": "snapshot" | "fills";
    "app.ingest.fill_count": number;
    "app.ingest.duplicate": boolean;
    "app.idempotency.replayed": boolean;
    "app.bridge.failed_call": string;
    "app.broker.bridge_key_set": boolean;
    "app.broker.bridge_disabled": boolean;
    "app.checkout.provider": string;
    "app.payment.count": number;
    "app.payout.count": number;
    "app.fill.count": number;
    "app.snapshot.count": number;
    "app.trading_account.count": number;
    "app.user.count": number;
    "app.user.banned": boolean;
    "app.target_user.id": string;
    "app.kyc.verified": boolean;
    "app.role.name": string;
    "app.role.id": string;
    "app.role.count": number;
    "app.firm.id": string;
    "app.firm.product_count": number;
    "app.firm.broker_count": number;
    /** Traders made by the nightly demo reset. */
    "app.demo.trader_count": number;
}
