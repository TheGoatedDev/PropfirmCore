# Stripe Checkout, and one lifecycle for every payment event

Card payments go through hosted Stripe Checkout, using the official `stripe` SDK. Buying creates a Checkout Session for the product's first-phase fee in the firm's one currency. The session expires after 31 minutes, the shortest Stripe allows plus one minute for clock skew. The trader is sent to Stripe and comes back to `/checkout/return?payment=<id>`. That page polls the payment until it settles. A session that cannot be created fails its payment with 502.

The Stripe keys (a secret or restricted key, and the endpoint's `whsec_` signing secret) are on a `checkout_credentials` row, one row per provider. They are never in Firm config. An admin sets them with `PUT /v1/checkout/credentials/stripe`, behind `checkout:credentials`. A read shows only whether they are set, the mode and the last 4 characters. Every API process reloads them on the `firm_config` NOTIFY, as broker secrets do (ADR 0013). The Firm cannot switch to Stripe until its keys are set (422). A seed file may carry them for a new deployment.

Every provider event goes through one service. It locks the payment row, records the event id in `payment_events`, and applies one transition table, which `packages/specs/checkout.qnt` specifies:

| From     | Event        | To                                               |
| -------- | ------------ | ------------------------------------------------ |
| pending  | paid         | paid (opens the trading account, under the lock) |
| pending  | failed       | failed                                           |
| pending  | canceled     | canceled                                         |
| paid     | refunded     | refunded (fails the account)                     |
| paid     | disputed     | disputed (blocks payouts)                        |
| disputed | dispute won  | paid                                             |
| disputed | dispute lost | charged_back (fails the account)                 |

Any other pair changes nothing and returns 200. The event id is recorded even then, so a retry stays a no-op. The trace replay test runs the spec's traces against this service on Postgres.

Stripe events map as follows:

- `checkout.session.completed` with `payment_status` paid, or `checkout.session.async_payment_succeeded`, is paid.
- `async_payment_failed` is failed.
- `checkout.session.expired` is canceled.
- A full `charge.refunded` is refunded. A partial refund is logged and ignored.
- `charge.dispute.created` is disputed.
- `charge.dispute.closed` maps `won` and `warning_closed` to dispute won, and `lost` to dispute lost.

Charge and dispute events name the PaymentIntent, and its metadata holds the payment id. An event for a payment this deployment does not hold gets 200 and is ignored, so Stripe stops retrying it.

Admin Complete asks the payment's own provider first. For Stripe it retrieves the session and completes the payment only when Stripe holds the money. Admin Refund is a full refund of a `paid` payment whose account is still in evaluation and has no payouts; anything else gets 409. A manual refund applies at once. A Stripe refund is only requested, and `charge.refunded` applies it, which also covers refunds made in the Stripe dashboard. A request for a payout on an account with a disputed payment gets 409 `payment_disputed`. Dispute evidence is submitted in the Stripe dashboard. Manual payments never get disputes.

Out of scope: payouts already paid on an account whose dispute is lost are not recovered, partial refunds, more than one currency, customer emails, and notifications on disputes. The public demo stays on the manual provider.

Rejected:

- Stripe keys in `PUT /firm`: the Firm body is cached, ETagged and logged.
- Stripe Elements or Payment Links: Elements is more frontend for no gain, and Payment Links have no per-payment metadata.
- A hand-written signature check: the SDK's check is maintained by Stripe.
- Dedupe by the status guard alone: an early event retried later would apply.
- Refunds that fail the account at request time: Stripe can still refuse.
