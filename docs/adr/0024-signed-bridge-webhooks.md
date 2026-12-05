# Webhook bridges get signed Standard Webhooks

A webhook bridge used to get a bare JSON body (`{ action, accountId, amount }`) in float major units, with the Bridge key as `Authorization: Bearer`, in one 5-second attempt.

Each call is now a Standard Webhooks delivery: the body is `{ type, timestamp, data }` (`account.withdraw`, `account.deposit`, `account.freeze`, `account.unfreeze`, `account.provision`, `position.close`; schemas in `@propfirmcore/contracts/brokers`), signed with the Bridge key as a raw secret in `webhook-id`, `webhook-timestamp` and `webhook-signature`. The key itself no longer travels. Money is integer minor units with the firm's `currency`. A timeout, network error, 429 or 5xx is retried twice with exponential backoff (250 ms, 500 ms) under the same `webhook-id`, so a bridge can drop repeats.

The bridge stays synchronous: `account.provision` answers with the broker login, and a payout is debited only after `account.withdraw` succeeds. So retries run inside the request, not as a NATS job (ADR 0017). If bridges ever become fire-and-forget, move each delivery to a job with its own wide event.

Rejected: keeping Bearer auth beside the signature (the secret would still cross the wire), and queueing deliveries now (the caller needs the bridge's answer).
