# Self-host PropfirmCore

One Docker Compose file runs the whole firm: `infra/deploy/compose.yaml`.
Production at propfirm.thegoated.dev runs the same file on Coolify (ADR 0030).

## What runs

| Service      | Image                     | Job                                                                             |
| ------------ | ------------------------- | ------------------------------------------------------------------------------- |
| `caddy`      | `caddy:2-alpine`          | Routes `/api` to the API, `/admin` to the admin app, the rest to the trader app |
| `migrate`    | `propfirmcore-api`        | Applies database migrations, then exits                                         |
| `api`        | `propfirmcore-api`        | HTTP API; seeds the firm and the first admin on first boot                      |
| `worker`     | `propfirmcore-api`        | Settles broker snapshots and fills from NATS                                    |
| `trader-web` | `propfirmcore-trader-web` | Trader app                                                                      |
| `admin-web`  | `propfirmcore-admin-web`  | Admin app, under `/admin`                                                       |
| `postgres`   | `postgres:17-alpine`      | Data, in the `pgdata` volume                                                    |
| `nats`       | `nats:2-alpine`           | JetStream queue, in the `natsdata` volume                                       |

Images are on `ghcr.io/thegoateddev`. Each release pushes `1.2.3`, `1.2`,
`sha-<commit>` and `latest`.

## Run it

You need Docker with Compose v2 and a domain with TLS in front of the host.
Caddy listens on plain HTTP; terminate TLS in your own proxy or load balancer.

1. Copy `infra/deploy/compose.yaml`, `infra/deploy/compose.ports.yaml` and
   `infra/deploy/env.example` to the host.
2. Copy `env.example` to `.env` and fill it in. Make each secret with
   `openssl rand -hex 32`. Set `PUBLIC_URL` to the address users open.
3. Pin a release: set `IMAGE_TAG=1.2.3`. Without it you get `latest`.
4. Start it:

    ```sh
    docker compose -f compose.yaml -f compose.ports.yaml up -d --wait
    ```

5. Check it: `curl https://<your domain>/api/ready` returns `{"ok":true}`.
6. Sign in to `https://<your domain>/admin` with `BOOTSTRAP_ADMIN_EMAIL` and
   `BOOTSTRAP_ADMIN_PASSWORD`. Change the password after the first sign-in.

`compose.ports.yaml` publishes Caddy on `HTTP_PORT` (default 80). Leave it out
when your proxy joins the Compose network instead, as Coolify's does.

## Your firm

The API seeds the firm from `FIRM_CONFIG_PATH` when the database has none.
The default is the bundled example firm (`packages/config/firm.example.json`),
which uses the loopback broker. To start from your own config, mount it into
`api` and `worker` and point `FIRM_CONFIG_PATH` at it. After the first boot,
edit the firm in the admin app; the file is not read again.

The example firm's loopback ingest key is `dev`. Rotate it in the admin app
(Brokers) before any real broker sends data.

## More than one Brand

A Firm can sell under several Brands on the same deployment (ADR 0033). In
the admin app, open Branding, add a Brand and give it its hosts, such as
`beta.example.com`. Point each host's DNS at the same server and add it to
your TLS proxy (in Coolify, add the domain to the `caddy` service). A host no
Brand lists shows the first Brand. Traders sign in with one login on every
Brand; each Brand shows only its own Products.

## Card payments (Stripe)

The example firm takes payments by hand: an admin marks each one paid.
To take cards through Stripe Checkout:

1. In the Stripe dashboard, add a webhook endpoint at
   `https://<your domain>/api/v1/payment-webhooks/stripe` with these events:
   `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
   `checkout.session.async_payment_failed`, `checkout.session.expired`,
   `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed`.
2. In the admin app, open Firm and paste the secret key (`sk_` or `rk_`) and
   the endpoint's signing secret (`whsec_`) under Stripe keys.
3. Choose Stripe as the checkout provider and save. The firm's currency is
   the charge currency.

Traders return to `PUBLIC_URL` after paying (`TRADER_URL` in the compose
file). Refunds start from the admin Payments page or the Stripe dashboard;
either way, the account fails when Stripe confirms. Answer disputes in the
Stripe dashboard. Decisions are in ADR 0031.

To try it locally, run `stripe listen --forward-to
localhost:3000/v1/payment-webhooks/stripe` and use its `whsec_` with a test
key.

## Payouts

By default PropfirmCore does not send cash. Approve a payout, send the money
from your bank, then Pay it to mark it paid. On the admin Payouts page,
Export approved downloads a CSV of every approved payout paid by hand
(trader name and email, trading account, amount in major units, currency,
full destination details) for your bank batch. The export needs the
`payout:pay` permission.

To have Pay send the cash, run a payer service and set the webhook rail:

1. Firm settings, Webhook rail secret: save a Standard Webhooks secret
   (`whsec_…`) that your service also holds.
2. Firm settings, Payouts: choose Signed webhook for bank or crypto payouts
   and set the payer service URL.

Pay then POSTs `{ type: "payout.send", key, payoutId, attempt, amount,
currency, destination }`, signed, with `webhook-id` set to `key`. Amount is
in minor units. Dedupe on `key`. Reply 2xx (optionally `{ ref }`), or 4xx to
refuse. A refused attempt goes back to approved. Once the cash moves (or
cannot), POST `{ type: "payout.sent" | "payout.failed", key, ref? }`, signed
with the same secret, to `/v1/payout-webhooks/webhook`. Answer
`GET <url>/<key>` with `{ status: "sent" | "failed" | "pending" }`, or 404
for a key you never received.

To pay bank payouts from a Wise business balance instead:

1. Firm settings, Wise: save an API token, the business profile id and
   Wise's webhook public key (sandbox or live, from Wise's webhook docs).
   For a UK or EEA profile also save an SCA private key whose public key
   you uploaded in Wise, or funding fails Strong Customer Authentication.
   For sandbox set the API URL to `https://api.wise-sandbox.com`.
2. In Wise, subscribe `https://<api>/v1/payout-webhooks/wise` to
   `transfers#state-change`.
3. Firm settings, Payouts: choose Wise for bank payouts.

To pay crypto payouts in USDC from a Circle developer-controlled wallet:

1. Firm settings, USDC (Circle): save the API key, entity secret, wallet
   id and Circle's USDC token id for the wallet's chain. Fund the wallet
   with USDC and gas, or use Circle Gas Station.
2. In Circle, subscribe `https://<api>/v1/payout-webhooks/usdc` to
   `transactions.outbound`.
3. Firm settings, Payouts: choose USDC (Circle) for crypto payouts. The
   firm currency must be USD.

Traders then see Wise's fee before they request. Wise cannot take ACH
destinations (it needs the holder's address), so pay those by hand.

Traders save their bank account or USDC wallet under Payout destinations.
That needs two settings in `.env`:

- `SMTP_URL` (and `MAIL_FROM`): each new destination is confirmed by email.
- `DATA_ENCRYPTION_KEY` (`openssl rand -base64 32`): destinations are
  stored encrypted with it. Back it up with the database. Without it, saved
  destinations cannot be read.

A confirmed destination takes payouts after a hold, 24 hours unless Firm
config sets `payout.destinationHoldHours`.

## MetaTrader 5 broker

The MT5 bridge connects a firm's MT5 server through the Manager API, which
runs on Windows only. Run it on a Windows Server 2022 host that can reach
the MT5 server:

1. In the admin app, add a Broker with the webhook bridge and set its URL to
   the bridge, e.g. `https://mt5-bridge.example.com/`. Set a Bridge key and
   rotate the Ingest key; copy both.
2. Make a manager account on the MT5 server with rights to add users, change
   balances, edit rights and close positions.
3. Run `ghcr.io/<owner>/propfirmcore-mt5-bridge:<version>` with:
   `CORE_URL` (the API's public URL), `INGEST_KEY`, `BRIDGE_KEY`,
   `FIRM_CURRENCY`, `MT5_SERVER` (host:port), `MT5_LOGIN`, `MT5_PASSWORD`,
   `MT5_GROUP` (e.g. `real\prop`), and optionally `MT5_LEVERAGE` (100),
   `MT5_SERVER_ID` (`mt5`), `SYMBOL_CLASSES` (e.g. `Crypto\=crypto,Indices\=futures`).
   Run it with `--check-config` first: it connects and checks the group's
   currency.
4. Put the bridge behind HTTPS on port 4100.

Traders who buy a product on that Broker get an MT5 login. The bridge is
not deployed by the compose file. Decisions are in ADR 0035. Locally,
`MT5_CLIENT=fake` runs it on an in-memory MT5 with a `/dev` API.

## Upgrade

Set `IMAGE_TAG` to the new release and run the same `up -d --wait`. `migrate`
runs before `api` and `worker` start.

## Back up

Postgres holds everything. Back up the `pgdata` volume, or run `pg_dump`
against the `postgres` service on a schedule. NATS only holds work in flight.

## Public demo only

`DEMO_RESET=enabled` shows a reset notice on both sign-in pages and allows
`pnpm demo:reset` in the `api` container. That command deletes every row,
then reseeds the firm, the admin and demo traders. Never set it on a real firm.
