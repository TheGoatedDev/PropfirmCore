# MT5 bridge over the Manager API, and a close outbox

A firm on MetaTrader 5 runs `apps/mt5-bridge-py`, a Python service on a Windows host beside its MT5 server. It talks to MT5 through MetaQuotes' Manager API (the `MT5Manager` package, Windows only) and to the core as a webhook Broker: the core posts signed bridge webhooks (ADR 0024) to the Broker's `bridge.url`, and the bridge posts fills and snapshots to Ingest with the Broker's Ingest key. The core does not change for MT5.

The bridge keeps no database. A trading account is linked to its MT5 user by the account id on the user's `Account` field. Every user is made in one group with one leverage, both from env. The group's currency must be the firm's currency, or the bridge refuses to start and provision returns 422.

Bridge actions on MT5:

- Provision finds the user by account id or adds one, then sets a new password. A retry after a lost answer finds the same user. The starting balance is one balance deal with comment `init:<accountId>`.
- Withdraw and deposit are balance deals whose comment is the webhook id (hashed when longer than 31 characters). The bridge looks for that comment before acting, so a resend applies once. Callers pass a stable operation id (`payout-<id>-withdraw`), so an admin re-approving after a lost answer sends the same webhook id.
- Freeze and unfreeze set and clear the trade-disabled right.
- Close position closes at market. A position that is not open gets 2xx.

Each MT5 trade deal goes to Ingest as a fill with id `mt5:<server>:deal:<ticket>`, qty in lots and the contract size as multiplier. Symbol path prefixes from env pick the asset class; the default is fx. A snapshot of every linked user goes every 5 s. Fills the core cannot take yet (frozen, 429, 5xx) wait in memory. Every 5 minutes, and at start, reconcile posts deals from MT5 history that the core has not accepted from this bridge, compares balances and posts a snapshot. Each gap is a `reconcile.gap` span.

Breach closes used to be sent once after the settle transaction; a failed send was lost. They now go in a `pending_closes` table inside the transaction, are sent after commit, and are deleted only when the Broker confirms. The worker retries due rows with backoff from 5 s to 10 minutes.

`packages/specs/bridge.qnt` specifies the core, the bridge and MT5 together: each money operation applies once, one MT5 user per account, the core's credentials log in, no breach close is dropped, and a frozen account cannot trade. Both the TypeScript side and the Python bridge replay its traces.

The image is `infra/docker/mt5-bridge.windows.Dockerfile` (Windows Server Core 2022), built and pushed to GHCR on each release. It is not deployed by this repo. Manager API names are checked against the package's type stub; units and live behaviour are marked unverified until tested on a real server.

Rejected:

- The MT5 Web API or a server plugin: the Web API lacks deal sinks; a plugin is C++ inside the trade server.
- A bridge database for the account-to-login map: the MT5 user already holds it.
- Dedupe of money calls in bridge memory: lost on restart.
- Reconcile in the core: the core would need MT5 knowledge.
