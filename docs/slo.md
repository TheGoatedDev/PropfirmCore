# SLOs

Every SLI is a query over wide events (the root span of each unit of work).
Field names are in `packages/telemetry/src/fields.ts`. The alert configuration
in the telemetry backend follows this file.

Window: rolling 28 days.

| Service                                         | SLI          | Target | Notes                                                                                                                                                                                                                                                                     |
| ----------------------------------------------- | ------------ | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| propfirmcore-api                                | Availability | 99.5%  | Good: `http.response.status_code` < 500. Valid: every request except `/health` and `/ready`. A 4xx is good.                                                                                                                                                               |
| propfirmcore-api                                | Latency      | 95%    | Non-5xx requests under the threshold of their `app.slo.class`: `interactive` 300 ms, `standard` 1 s, `heavy` 5 s. The map is in `apps/api/src/shared/slo.ts`: `interactive` for single-entity reads and `getMe`, `heavy` for `getStatsOverview`, `standard` for the rest. |
| propfirmcore-api                                | Webhooks     | 99%    | Bridge deliveries: `webhook *` events with `app.webhook.will_retry` false (the last attempt of each delivery). Good: `app.webhook.response_status` is 2xx.                                                                                                                |
| propfirmcore-trader-web, propfirmcore-admin-web | Availability | 99.5%  | Good: `http.response.status_code` < 500. Valid: every page and server-function request; built assets get no event. A redirect or 4xx is good.                                                                                                                             |
| propfirmcore-worker                             | Jobs         | 99.5%  | `job ingest.snapshot` and `job ingest.fills` runs. Good: the run has `app.job.age_ms` at or under `app.job.deadline_ms` (60 s), the age since the first enqueue. Finished: a run succeeds or `app.job.will_retry` is false.                                               |

## Alerts

Each SLO gets four burn-rate alerts. An alert fires only when both windows are
above the rate and the long window has 10 or more bad events.

| Burn rate | Long window | Short window | Action |
| --------- | ----------- | ------------ | ------ |
| 14.4x     | 1 h         | 5 min        | Page   |
| 6x        | 6 h         | 30 min       | Page   |
| 3x        | 1 d         | 2 h          | Ticket |
| 1x        | 3 d         | 6 h          | Ticket |

| Alert                 | Runbook                                                                |
| --------------------- | ---------------------------------------------------------------------- |
| api-availability-burn | [runbooks/api-availability-burn.md](runbooks/api-availability-burn.md) |
| api-latency-burn      | [runbooks/api-latency-burn.md](runbooks/api-latency-burn.md)           |
| worker-jobs-burn      | [runbooks/worker-jobs-burn.md](runbooks/worker-jobs-burn.md)           |
| api-webhooks-burn     | [runbooks/api-webhooks-burn.md](runbooks/api-webhooks-burn.md)         |
| web-availability-burn | [runbooks/web-availability-burn.md](runbooks/web-availability-burn.md) |

Threshold alerts outside the SLOs:

| Alert                     | Fires when                                                                 | Action | Runbook                                                                        |
| ------------------------- | -------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------ |
| payouts-stuck-withdrawing | `job payouts_sweep` events have `app.payout.stuck` > 0 for 10 min in a row | Page   | [runbooks/payouts-stuck-withdrawing.md](runbooks/payouts-stuck-withdrawing.md) |
| ingest-broker-clock-skew  | max `app.ingest.stale_by_ms` over 15 min > 30 000                          | Ticket | [runbooks/ingest-broker-clock-skew.md](runbooks/ingest-broker-clock-skew.md)   |

No other alerts on request paths. Queue depth, disk and certificate expiry are
infrastructure alerts.

## Error budget policy

- A spent budget puts reliability work for that service ahead of features until it is back in budget.
- An incident that uses more than 20% of a window's budget gets a written postmortem.
- Review targets each quarter and after each postmortem.
