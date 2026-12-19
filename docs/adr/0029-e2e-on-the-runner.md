# E2E runs on the CI runner until review environments exist

The Playwright suite ran only on developer machines, so a UI or flow regression could reach `main` unnoticed. The pipeline standard runs E2E against a deployed review environment, but this repository has no deploy workflows yet: hosting is still open (plan item 2).

The suite needs no deployed environment. Testcontainers starts Postgres and NATS, `start-api-worker.ts` runs the API and worker, and `serve-web.ts` builds each web app and serves it behind the Caddy stand-in in `packages/test-utils/src/edge.ts`. So `.github/workflows/e2e.yml` runs `pnpm test:e2e` on a standard runner for every ready pull request, with the same triggers as `ci.yml`. It is one job, Chromium only, with Playwright's CI settings (two retries, `forbidOnly`). On failure it uploads the report and traces for 7 days.

`ci.yml` stays checks only. When `deploy-review.yml` exists, this job moves there and runs against the review environment's URL; `e2e.yml` is then deleted.

Rejected: a step in `ci.yml` (every check would wait on the build and the suite), waiting for review environments (no E2E in CI until hosting is chosen), the full browser matrix (kept for UAT).
