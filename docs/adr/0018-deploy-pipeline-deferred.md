# Deploy pipeline waits for a hosting choice

The pipeline standard has review environments on a `deploy-review` label, an optional UAT, production deploys by tag from `versioning.yml`, and reusable `_deploy.yml` and `_teardown.yml`. All of them need a deploy target, and hosting is not chosen.

For now the repo has only `ci.yml` (PR checks) and `versioning.yml` (Release Please, tags `v1.2.3`). There is no `deploy-review.yml`, `deploy-uat.yml`, `deploy-prod.yml`, `_deploy.yml` or `_teardown.yml`, and `versioning.yml` does not dispatch a production deploy.

E2E tests run against a deployed environment, so they left PR CI with this change. Until review environments exist, run `pnpm test:e2e` locally before merging a change that touches the web apps or the API flows they cover. Integration tests (`pnpm test:int`, Testcontainers) still run in CI.

When hosting is chosen: add `_deploy.yml` with the project's build, migrate and deploy steps, then `deploy-review.yml` with its Playwright `e2e` job, `deploy-prod.yml`, and the dispatch step plus `actions: write` in `versioning.yml`. UAT stays absent until a persistent acceptance environment is needed.

Rejected: keeping E2E in `ci.yml` against a stack started on the runner (the standard keeps E2E out of PR checks and runs it against a deployed environment), and writing deploy workflows for a guessed host.
