# api-latency-burn

## What it means

Too many non-5xx API requests were slower than the threshold of their
`app.slo.class` (1 s for `standard`).

## First three queries

1. Slow events grouped by `app.api.operation_id`, p95 duration.
2. For the slowest operation, `app.db.query_count` and `app.db.duration_ms`, to find query storms or slow queries.
3. The same operation's `app.http_client.duration_ms`, to find a slow broker bridge.

## Known causes and fixes

- Payout approve and checkout complete call the broker bridge inside the request; a slow bridge makes them slow. Check the `payout approve` and `checkout complete` child spans.
- A high `app.db.query_count` on a list route: a missing index or an N+1 query.
