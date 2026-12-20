# ingest-broker-clock-skew

## What it means

A broker sends snapshots whose `ts` is well behind our clock. Ingest drops a
snapshot older than the last one settled (ADR 0036), and approve and reject move
that mark to our time. With skew, the first snapshot after a payout is dropped,
and the book waits for a later one.

## First three queries

1. `job ingest.snapshot` events with `app.ingest.stale` true, grouped by `app.broker.id` (or the account's broker), with max `app.ingest.stale_by_ms`.
2. The same events over time, to see whether the skew is steady or growing.
3. `app.ingest.stale_by_ms` on accounts with a payout approved or rejected in the window. A spike there alone is expected and short.

## Known causes and fixes

- The broker host clock drifts: ask the broker to run NTP. Skew under a few seconds needs no action.
- Snapshots queued at the broker and sent late: the same drop, with the same cure. Check the broker's own queue.
- A steady skew over the snapshot interval means every snapshot after a payout is dropped until the next one. Books still catch up; nothing is lost.
