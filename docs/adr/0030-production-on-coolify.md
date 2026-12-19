# Production deploys to one Coolify service per release

Hosting is chosen: a Coolify 4 server ("Box-1 - Master") already runs the owner's other apps under `*.thegoated.dev`. Production is `https://propfirm.thegoated.dev`, behind one proxied Cloudflare record. This supersedes ADR 0018 for production. Review environments and UAT stay absent, so `e2e.yml` keeps running on the CI runner (ADR 0029).

The deployment is one Coolify Docker Compose service built from `infra/deploy/compose.yaml`: `caddy`, `api`, `worker`, `trader-web`, `admin-web`, `migrate`, `postgres` and `nats`. Coolify's proxy terminates TLS and sends the domain to `caddy`, which routes `/api`, `/admin` and `/` the same way the local stack does. The file takes everything from env and has no Coolify-only keys, so it is also the bundle a firm runs itself (`docs/self-host.md`). Postgres and NATS keep their data in named volumes.

`versioning.yml` dispatches `deploy-prod.yml` with each new release tag. `deploy-prod.yml` also runs on `release: published` and by hand with a `tag` and a `reason`, which is the rollback path. It calls `release-images.yml`, which builds the tag's images or re-tags an existing `sha-<commit>` image, then calls `_deploy.yml` in the `prod` GitHub Environment. The owner is the environment's required reviewer, so nothing reaches production without approval.

`_deploy.yml` calls the Coolify REST API with a token. It pushes the compose file at the deployed commit, writes the env (`IMAGE_TAG=sha-<commit>` plus the `PROD_*` secrets), restarts the service with `latest=true` to pull images, then polls `/api/health` until `version` equals the commit and `/api/ready` answers. The secrets live only in the `prod` environment; Coolify receives them on each deploy. The service UUID is the `COOLIFY_SERVICE_UUID` environment variable. The one-time Coolify, DNS and GitHub setup is in `docs/runbooks/deploy-bootstrap.md`.

Production is also the public demo. `DEMO_RESET=enabled` shows a reset notice on both sign-in pages, and a Coolify scheduled task runs `pnpm demo:reset` in `api` at 03:00 UTC: it truncates every table, reseeds the firm and the bootstrap admin, and seeds demo traders through the API. The command refuses to run without the flag.

Rejected: one Coolify application per service (seven resources to keep in step, and no self-host bundle), a wildcard domain per environment (Universal SSL covers one level only, and there are no review environments), Coolify building from git (images are already built once per release in CI), and storing secrets in Coolify only (a rebuild of the service would lose them).

Follow-ups: scheduled Postgres backups, and whether the mock broker belongs in production.
