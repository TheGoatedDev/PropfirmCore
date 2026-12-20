# payouts-stuck-withdrawing

## What it means

Payouts stay `withdrawing` after several sweeps. Their withdraw was sent, or
may have been, but `approved` was never committed. The amount stays reserved
and the broker stays frozen on freeze-until-approved products.

## First three queries

1. `job payouts_sweep` events with status ERROR, grouped by `error.type`.
2. `payout approve` events with `app.error.code` = `bridge_failed`, grouped by `app.trading_account.id`.
3. `webhook *` events for the account's broker, to see whether the bridge answers.

## Known causes and fixes

- The broker bridge is down or refusing: see `api-webhooks-burn`. The sweep finishes the payouts once it answers. Do nothing else.
- The bridge account or broker is gone: reject the payout in the admin. Reject sends the withdraw and a deposit with fixed keys, so the broker nets to zero.
- Never set the status by hand in SQL. The broker may hold the withdraw, and only the keyed calls keep it applied once.
