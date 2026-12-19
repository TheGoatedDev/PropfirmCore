<div align="center">

<picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo-light.svg">
    <img src="docs/logo.svg" width="112" alt="">
</picture>

# PropfirmCore

**Run a prop firm from one codebase: eval and funded phases, accounts settled from broker data, payments in and payouts out.**

[![CI](https://github.com/TheGoatedDev/PropfirmCore/actions/workflows/ci.yml/badge.svg)](https://github.com/TheGoatedDev/PropfirmCore/actions/workflows/ci.yml)
[![E2E](https://github.com/TheGoatedDev/PropfirmCore/actions/workflows/e2e.yml/badge.svg)](https://github.com/TheGoatedDev/PropfirmCore/actions/workflows/e2e.yml)
[![Node 24](https://img.shields.io/badge/node-24-22c55e?logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![pnpm 11](https://img.shields.io/badge/pnpm-11-f69220?logo=pnpm&logoColor=white)](https://pnpm.io)
[![Postgres](https://img.shields.io/badge/DB-Postgres-4169e1?logo=postgresql&logoColor=fff)](https://www.postgresql.org)
[![NATS JetStream](https://img.shields.io/badge/queue-NATS%20JetStream-27aae1?logo=natsdotio&logoColor=fff)](https://nats.io)
[![License: MIT](https://img.shields.io/badge/license-MIT-14161a)](LICENSE)

[**propfirm.thegoated.dev →**](https://propfirm.thegoated.dev)

[Commands](#commands) · [Layout](#layout) · [API conventions](#api-conventions) · [CI](#ci) · [Self-host](docs/self-host.md) · [ADRs](docs/adr)

</div>

---

## What it does

- **Products with phases.** Eval and funded phases, each with its own rules, run by the rule engine in `packages/domain`.
- **Accounts settled from the broker.** Snapshots and fills stream in over NATS JetStream and settle trading accounts.
- **Money in and out.** Checkout takes payments; payouts pay traders. Money is integer minor units plus currency.
- **Two apps.** A trader app and an admin app, both carrying the Firm's brand.
- **One spec.** Every route is in the OpenAPI spec, and the typed client is generated from it.

Domain language is in [CONTEXT.md](CONTEXT.md); decisions are in [docs/adr](docs/adr).

TypeScript monorepo on pnpm workspaces and Turborepo. Node 24, pnpm 11. Exact dependency versions only, each set once in the `catalog:` of `pnpm-workspace.yaml`; package.json entries say `catalog:`.

## Commands

```sh
pnpm install
pnpm dev            # compose infra, migrate, then every app in watch mode
pnpm lint           # biome, per package through turbo
pnpm typecheck
pnpm test:unit
pnpm test:int       # Testcontainers: Postgres and NATS in Docker
pnpm test:e2e       # Playwright against the built apps; CI runs it on every ready PR (e2e.yml)
pnpm db:generate    # write a migration after a schema change
pnpm db:migrate
pnpm generate        # export the spec, then regenerate the Kubb client from it
```

Traces: `OTEL_EXPORTER_OTLP_ENDPOINT=http://jaeger:4318 docker compose -f infra/compose.yaml --profile app --profile ui --profile o11y up -d --build`, then open Jaeger at http://localhost:16686. The API, worker and both web servers export; without the variable nothing is exported.

Copy `.env.example` to `.env`. `TEST_API_PORT`, `TEST_TRADER_PORT` and `TEST_ADMIN_PORT` move the test ports when 3000, 5173 or 5174 are busy.

## Layout

| Path                                   | What                                                                                                                                                                                                                                               |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api`                             | Hono API and NATS worker. `src/main.ts` serves HTTP, `src/worker.ts` settles ingest, `src/app.ts` builds the app, `src/container.ts` the awilix container.                                                                                         |
| `apps/api/src/modules/<name>`          | One folder per resource (`checkout`, `payouts`, `trading-accounts`, ...). `index.ts` registers its services and mounts its routes.                                                                                                                 |
| `apps/api/src/shared`                  | Cross-module HTTP code: auth, problem+json errors, idempotency, pagination, wide event.                                                                                                                                                            |
| `apps/trader-web`, `apps/admin-web`    | TanStack Start apps: the server renders the HTML shell with the Firm brand, pages render in the browser. `src/routes` stay thin and render `src/features/<module>`; shared hooks in `src/hooks`, helpers in `src/lib`; Playwright specs in `e2e/`. |
| `apps/mock-broker`, `apps/ingest-load` | Dev broker that streams snapshots and fills; ingest load generator.                                                                                                                                                                                |
| `packages/db`                          | Drizzle schema, client and migrations (`drizzle/`).                                                                                                                                                                                                |
| `packages/contracts`                   | Zod wire schemas shared by the API and the apps, plus money conversion.                                                                                                                                                                            |
| `packages/api-client`                  | Spec (`openapi.json`) and the Kubb client with TanStack Query hooks (`src/gen`). Committed.                                                                                                                                                        |
| `packages/domain`                      | Rule engine and settle logic. No I/O.                                                                                                                                                                                                              |
| `packages/access`                      | Roles and permissions.                                                                                                                                                                                                                             |
| `packages/telemetry`                   | OpenTelemetry wide-event helpers and the field registry.                                                                                                                                                                                           |
| `packages/ui`, `packages/config`       | Shared UI components; firm config examples.                                                                                                                                                                                                        |
| `infra`                                | `compose.yaml` for local Postgres, NATS and the app images; Dockerfiles under `docker/`.                                                                                                                                                           |
| `docs`                                 | ADRs, SLOs and runbooks.                                                                                                                                                                                                                           |

## API conventions

- Every route is under `/v1`, defined with `@hono/zod-openapi`. The spec is served at `/openapi.json`, docs at `/docs` (ADR 0016). `/health` and `/ready` sit outside `/v1`.
- Errors are `application/problem+json` with a `code`; clients branch on `code`. Expected service failures are neverthrow Results (ADR 0021).
- Lists return `{ data, nextCursor }`. Money is integer minor units plus `currency` (ADR 0020). New ids are CUID2 (ADR 0019).
- Money-moving POSTs need an `Idempotency-Key`. Responses carry `X-Request-Id`.
- One OpenTelemetry wide event per request and per job run (ADR 0023). Export is set by `OTEL_*` env.
- Background jobs run on NATS JetStream (ADR 0002, ADR 0017).

## CI

`ci.yml` runs on ready pull requests: actionlint, then `turbo run lint typecheck test test:int --affected`, a check that the committed spec and client match the code, a check that migrations match the schema, and `oasdiff breaking` against the spec on `main`. `versioning.yml` runs Release Please on `main` and tags `v1.2.3`. `versioning.yml` then dispatches `deploy-prod.yml`, which builds the release images and, after approval in the `prod` environment, deploys them to Coolify at https://propfirm.thegoated.dev (ADR 0030). To run PropfirmCore yourself, see [docs/self-host.md](docs/self-host.md).

Install [Renovate](https://github.com/apps/renovate) on this repo so dependency PRs show up. Local workflow lint: `brew install actionlint`.

## License

[MIT](LICENSE)
