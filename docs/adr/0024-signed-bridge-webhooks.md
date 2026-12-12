# Webhook bridges get signed Standard Webhooks

A webhook bridge used to get a bare JSON body (`{ action, accountId, amount }`) in float major units, with the Bridge key as `Authorization: Bearer`, in one 5-second attempt.

Each call is now a Standard Webhooks delivery: the body is `{ type, timestamp, data }` (`account.withdrawn`, `account.deposited`, `account.frozen`, `account.unfrozen`, `account.provisioned`, `position.closed`; schemas in `@propfirmcore/contracts/brokers`), signed with the Bridge key as a raw secret in `webhook-id`, `webhook-timestamp` and `webhook-signature`. The key itself no longer travels. Event types are `resource.pastTenseVerb` like any outbound webhook, although the bridge carries out the action itself and answers synchronously. Money is integer minor units with the firm's `currency`. A timeout, network error, 429 or 5xx is retried twice with exponential backoff (250 ms, 500 ms) under the same `webhook-id`, so a bridge can drop repeats.

Replacing a Bridge key keeps the old one in `bridge_key_previous` for 24 hours. Deliveries carry one signature per key in that window, so a bridge can roll over without dropping calls. Clearing the key drops both.

After 5 failed deliveries in a row (each counted once, after its last attempt), the Broker row gets `bridge_disabled_at` and a NOTIFY reloads every process. A disabled bridge refuses every call without delivering, so the caller gets its usual `bridge_failed` 502. Admins see it on the Brokers page and the Broker's page, and `POST /brokers/{id}/enable-bridge` clears it. Any success resets the count. The count is written outside the caller's transaction, so a rolled-back payout still counts its failure.

Each delivery attempt is its own wide event (`webhook <type>`), linked to the request and carrying `app.webhook.*` fields.

The bridge stays synchronous: `account.provisioned` answers with the broker login, and a payout is debited only after `account.withdrawn` succeeds. So retries run inside the request, not as a NATS job (ADR 0017). If bridges ever become fire-and-forget, move each delivery to a job.

Rejected: keeping Bearer auth beside the signature (the secret would still cross the wire), queueing deliveries now (the caller needs the bridge's answer), and command names such as `account.withdraw` (the outbound webhook standard asks for past tense).
