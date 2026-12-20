/**
 * Every wide-event field and its type. `event.set()` accepts only these.
 * Add a key here in the same change that sets it; search for an existing
 * key with the same meaning first. Never rename or retype a key in production.
 *
 * Privacy: IDs only. No email, name, body, token, key or header value
 * outside the allowlist (user-agent, content-type, content-length).
 */
export interface EventFields {
    "app.affiliate.code_created": boolean;
    "app.affiliate.id": string;
    "app.api_key.id": string;
    "app.api.operation_id": string;
    "app.auth.method": "session" | "api_key";
    /** The server's in-memory Firm brand cache. */
    "app.brand.cache": "hit" | "miss" | "error";
    /** `hit` when a Brand lists the host, `default` when it fell back. */
    "app.brand.host_match": "hit" | "default";
    /** The Brand the request's host picked. */
    "app.brand.id": string;
    "app.bridge.failed_call": string;
    "app.broker.bridge_disabled": boolean;
    "app.broker.bridge_key_set": boolean;

    // Business
    "app.broker.id": string;
    "app.checkout.provider": string;
    "app.client.platform": string;
    "app.client.version": string;
    /** Breach closes the bridge failed to confirm in this unit of work. */
    "app.close.failed": number;
    /** Breach closes still waiting, across all accounts. */
    "app.close.pending": number;
    /** Breach closes the bridge confirmed in this unit of work. */
    "app.close.sent": number;
    "app.commission_payout.amount_minor": number;
    "app.commission_payout.id": string;
    "app.commission.id": string;
    "app.commission.kind": "commission" | "clawback" | "adjustment";
    "app.commission.status": string;
    "app.db.duration_ms": number;

    // Rollups (written by RollupSpanProcessor)
    "app.db.query_count": number;
    /** Traders made by the nightly demo reset. */
    "app.demo.trader_count": number;
    "app.error.code": string;
    "app.fill.count": number;
    "app.firm.broker_count": number;
    "app.firm.id": string;
    "app.firm.product_count": number;

    // Web server (Start): one event per page or server-fn request
    /** Where the sign-in guard sent the visitor (the redirect Location path). */
    "app.guard.redirect": string;
    "app.http_client.call_count": number;
    "app.http_client.duration_ms": number;
    "app.idempotency.replayed": boolean;
    "app.ingest.duplicate": boolean;
    "app.ingest.fill_count": number;
    "app.ingest.kind": "snapshot" | "fills";
    "app.ingest.stale": boolean;
    /** How far a dropped snapshot is behind the last one settled: broker clock skew. */
    "app.ingest.stale_by_ms": number;
    /** Since the first enqueue; the same on every redelivery. */
    "app.job.age_ms": number;
    "app.job.attempt": number;
    "app.job.deadline_ms": number;
    "app.job.id": string;

    // Job run
    "app.job.name": string;
    /** Enqueue to the start of the first run; set on attempt 1 only. */
    "app.job.queue_delay_ms": number;
    "app.job.will_retry": boolean;
    /** stale_ref | unknown_user | final_state | older_than_start | older_than_last */
    "app.kyc.event_ignored": string;
    "app.kyc.event_type": string;
    "app.kyc.provider": string;
    /** The provider's raw reason code; never free text. */
    "app.kyc.provider_code": string;
    "app.kyc.status": string;
    "app.mail.outcome": "sent" | "failed";
    "app.mail.template": string;
    "app.payment.count": number;
    "app.payment.event_duplicate": boolean;
    "app.payment.event_id": string;
    "app.payment.event_type": string;
    "app.payment.id": string;
    "app.payment.status": string;
    "app.payment.status_from": string;
    "app.payout_destination.id": string;
    "app.payout_destination.kind": "bank" | "crypto";
    "app.payout_rail.event_duplicate": boolean;
    "app.payout_rail.event_type": string;
    "app.payout_rail.flagged": number;
    "app.payout_rail.polled": number;
    "app.payout_rail.settled": number;
    "app.payout.attempt": number;
    "app.payout.count": number;
    "app.payout.fee_minor": number;
    "app.payout.id": string;
    "app.payout.provider_ref": string;
    "app.payout.rail": string;
    "app.payout.reason": string;
    "app.payout.send_error": "refused" | "unknown";
    "app.payout.status": string;
    /** Payouts still `withdrawing` after a sweep run. */
    "app.payout.stuck": number;
    "app.payout.target_currency": string;
    "app.payout.tx_hash": string;
    "app.posthog.distinct_id": string;
    // Client link (untrusted headers; never used for auth)
    "app.posthog.session_id": string;
    "app.product.id": string;
    "app.referral.affiliate_id": string;
    "app.referral.code_valid": boolean;
    // Request (semconv http.* comes from @hono/otel)
    "app.request.id": string;
    "app.role.count": number;
    "app.role.id": string;
    "app.role.name": string;
    "app.slo.class": "interactive" | "standard" | "heavy";
    "app.snapshot.count": number;
    "app.target_user.id": string;
    /** The request ran past the server's limit and got a 504. */
    "app.timeout": boolean;
    "app.trading_account.breach_count": number;
    "app.trading_account.close_count": number;
    "app.trading_account.count": number;
    "app.trading_account.id": string;
    "app.trading_account.phase_index": number;
    "app.trading_account.status": string;
    "app.trading_account.status_changed": boolean;
    "app.user.banned": boolean;
    "app.user.count": number;
    /** ISO 8601 UTC. */
    "app.user.created_at": string;
    "app.user.role": string;
    /** Since the delivery's first attempt. */
    "app.webhook.age_ms": number;
    "app.webhook.attempt": number;
    /** The Broker whose bridge endpoint this is. */
    "app.webhook.endpoint_id": string;
    "app.webhook.event_type": string;

    // Webhook delivery attempt (one event each)
    "app.webhook.id": string;
    "app.webhook.response_status": number;
    "app.webhook.will_retry": boolean;

    // Outcome
    "error.type": string;

    // Identity
    "user.id": string;
}
