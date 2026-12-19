# Production deploy bootstrap

One-time setup behind `deploy-prod.yml` (ADR 0030). Redo these steps only to rebuild production from nothing.

## Coolify

1. Project `PropfirmCore`, environment `production`, server `Box-1 - Master`.
2. Service `propfirmcore` from `infra/deploy/compose.yaml` (Docker Compose, base64 `docker_compose_raw`), no instant deploy.
3. Domain `https://propfirm.thegoated.dev` on the `caddy` container.
4. DNS: Coolify's Cloudflare integration creates the proxied `A` record for `propfirm.thegoated.dev` to the server's public IPv4.
5. Scheduled task `demo-reset` on the service: container `api`, command `pnpm demo:reset`, cron `0 3 * * *`, timeout 600 s.
6. An API token with read, write and deploy abilities for `_deploy.yml`.

Service UUID: `9jo31ku8ah8xiqnh1iiyyrcw`.

## GitHub

1. Environment `prod`, with the repo owner as required reviewer.
2. Environment variable `COOLIFY_SERVICE_UUID` set to the service UUID.
3. Environment secrets:

    | Secret                          | Source                                                     |
    | ------------------------------- | ---------------------------------------------------------- |
    | `PROD_COOLIFY_URL`              | Coolify base URL, no trailing slash                        |
    | `PROD_COOLIFY_TOKEN`            | The Coolify API token                                      |
    | `PROD_POSTGRES_PASSWORD`        | `openssl rand -hex 32`                                     |
    | `PROD_NATS_TOKEN`               | `openssl rand -hex 32`                                     |
    | `PROD_BETTER_AUTH_SECRET`       | `openssl rand -hex 32`                                     |
    | `PROD_BOOTSTRAP_ADMIN_EMAIL`    | Proton Pass, vault `Infra`, item `PropfirmCore prod admin` |
    | `PROD_BOOTSTRAP_ADMIN_PASSWORD` | Same item                                                  |

    Pipe generated values straight into `gh secret set --env prod`; never print them.

Changing `PROD_POSTGRES_PASSWORD` after the first deploy does not change the password inside the existing `pgdata` volume. Change it in Postgres first.

## First deploy

Merge the Release Please PR. `versioning.yml` dispatches `deploy-prod.yml`; approve the `prod` deployment in the run. The run ends when `https://propfirm.thegoated.dev/api/health` reports the release commit.

## Rollback

Run `deploy-prod.yml` by hand with the older tag and a reason. Migrations do not roll back; a release whose migration is not backward compatible needs a forward fix.

## Check the demo reset

In Coolify, run the `demo-reset` task now, or read its last execution. Exit code 0 and the log line `demo reset done` mean it worked.
