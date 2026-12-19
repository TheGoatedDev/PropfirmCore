# Payout rails: send cash on Pay, one attempt at a time

A payout with a destination can be sent by a rail instead of by hand. The firm picks a rail per destination kind in `payout.rails` (`bank`, `crypto`). A kind with no rail, or a payout with no destination, is paid by hand: Pay marks it paid, and the CSV export lists it. This release ships the `webhook` rail, which calls the firm's own payer service. Wise (bank) and Circle USDC (crypto) follow as adapters behind the same port.

Pay on a railed payout runs in two steps. Under the payout row lock it moves `approved` to `sending`, increments `attempt`, and commits. Then it calls the rail with the key `<payoutId>:<attempt>`. A crash between the two leaves a sending payout that reconcile asks the rail about; it never sends a second time. Pay on a sending payout changes nothing.

The rail answers in three ways:

- Accepted (2xx): the payout stays sending, with the rail's reference.
- Refused (4xx other than 408 and 429): the attempt failed. The payout is back to approved, and the next Pay is attempt N+1.
- Unknown (timeout, 5xx, network): the payout stays sending. The rail may have the attempt, so only its report decides.

Reports arrive as signed callbacks (`POST /v1/payout-webhooks/{rail}`), and later from the reconcile poll. Each goes through one function. It locks the payout, records the event id in `payout_rail_events`, and moves only the current attempt of a sending payout: sent to `paid`, failed to `approved`. A report for an old attempt, a retried event, or a report on a payout in any other state changes nothing and returns 200. Reject on a sending payout gets 409 `payout_sending`.

`packages/specs/payouts.qnt` specifies this. Its invariants are: cash leaves at most once per payout, paid only after the rail confirms the current attempt, a rejected payout never sent cash, and the account is debited exactly while approved, sending or paid. Two buggy variants (no attempt guard, reject while sending) must violate them. The replay test runs the fixed spec's traces against the services on Postgres.

Every 10 minutes each worker asks the rail about payouts sending for over an hour (`status`, by attempt key) and applies a final answer as a report, with event id `poll:<key>:<outcome>`, so repeated polls apply once. A payout still sending after 72 hours is flagged Needs attention on the admin Payouts page. Reconcile never sends.

Rail secrets are on a `payout_rail_credentials` row per rail, sealed with `DATA_ENCRYPTION_KEY`, set with `PUT /v1/payout-rails/{rail}/credentials` behind `payout:credentials`. Reads show only whether a secret is set and its last 4. Enabling a rail in Firm config without its secret gets 422.

The webhook rail signs with Standard Webhooks (`standardwebhooks`), with `webhook-id` = the attempt key, so the payer service can dedupe sends. It answers `GET <url>/<key>` for status; 404 means it never got the key, which counts as failed.

Out of scope: bulk pay (Pay stays per payout), automatic retries after a refusal, partial sends, and fee quotes for the webhook rail (the payer service owns fees).

Rejected:

- Mark sending and call the rail in one transaction: the row lock would be held over HTTP, and a rollback after the rail took the send would allow a second send.
- Dedupe by status alone: a late report for attempt 1 would settle attempt 2.
- Reject while sending, then reverse on the rail: the cash may already be gone.
- Rail secrets in `PUT /firm`: the Firm body is cached, ETagged and logged.
