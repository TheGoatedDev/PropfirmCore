# api-availability-burn

## What it means

More than the budgeted share of API requests returned a 5xx. Clients see
`internal_error`, `bridge_failed`, `ingest_unavailable` or `not_ready`.

## First three queries

1. 5xx events in the window, grouped by `app.api.operation_id` and `app.error.code`.
2. The same events grouped by `error.type` and `service.version`, to spot a bad deploy.
3. For the top group, `app.db.duration_ms` and `app.http_client.duration_ms`, to see whether Postgres or a broker bridge is slow or down.

## Known causes and fixes

- `bridge_failed` on payout or checkout routes: the broker bridge is down. Check the broker; nothing settled, clients retry.
- `ingest_unavailable`: NATS is down or unreachable. Check the NATS container.
- `not_ready` on `/ready` only: Postgres is unreachable. Probes are not in the SLI, but the API follows.
- A new `error.type` after a deploy: roll back to the previous `service.version`.
