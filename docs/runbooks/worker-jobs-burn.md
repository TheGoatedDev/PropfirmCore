# worker-jobs-burn

## What it means

Too many ingest settle runs failed or finished later than `app.job.deadline_ms`
after the first enqueue. Trading account books are stale.

## First three queries

1. `job ingest.*` events with status ERROR, grouped by `error.type` and `app.job.attempt`.
2. `app.job.queue_delay_ms` over time, to see whether the worker is behind.
3. Runs with `app.error.code` set (`not_found`, `unknown_product`, `frozen`), grouped by `app.trading_account.id`.

## Known causes and fixes

- Rising `app.job.queue_delay_ms` with no errors: the worker is behind. Scale the worker or look at `app.db.duration_ms` on its runs.
- Errors with a growing `app.job.attempt`: a poison message is redelivered. Find it by `app.job.id`.
- Postgres or the broker bridge down: see `api-availability-burn`.
