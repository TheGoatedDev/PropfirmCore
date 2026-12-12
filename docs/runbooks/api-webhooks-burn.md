# api-webhooks-burn

## What it means

Too many bridge deliveries failed on their last attempt. Payouts, freezes and
new accounts on the affected Brokers fail with `bridge_failed`, and after 5
failures in a row a Broker's bridge is disabled.

## First three queries

1. `webhook *` events with `app.webhook.will_retry` false and a non-2xx or missing `app.webhook.response_status`, grouped by `app.webhook.endpoint_id`.
2. The same events grouped by `app.webhook.response_status` and `error.type`, to tell timeouts and network errors from 4xx and 5xx.
3. Events with `app.broker.bridge_disabled`, to find bridges that were disabled.

## Known causes and fixes

- One Broker only: its bridge is down or rejects the calls. A 401 or signature error after a key change means the bridge still has the old key past the 24-hour overlap.
- All Brokers: outbound network or DNS from the API.
- A disabled bridge: fix the bridge, then re-enable it on the Broker's page (`POST /brokers/{id}/enable-bridge`).
