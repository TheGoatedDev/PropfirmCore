# The API spec and docs are public

Broker bridges call the ingest API (`/v1/ingest/*`) with an Ingest key, and outbound webhook bridges receive our Bridge key. Those bridges are written and run by brokers, not by us, so the API has third-party consumers. They need the contract without asking us for a build.

`GET /openapi.json` and the Scalar reference at `GET /docs` are served in every environment, unauthenticated. Every route lives under `/v1`; the spec's server URL is `/v1`, so paths in it read without the prefix. `GET /health` and `GET /ready` sit outside `/v1` and outside the spec.

Ingest keys travel as `Authorization: Bearer <key>`, the standard header for third-party API keys, in place of `X-Api-Key`. The spec documents the Ingest key as the `ingestKey` bearer scheme. Ingest keys come from the Better Auth `apiKey` plugin: one key per Broker, with `referenceId` set to the Broker id, made and revoked only through `/v1/brokers/{id}/rotate-ingest-key` and `/v1/brokers/{id}/ingest-key` (the plugin's own `/auth/api-key/*` routes are not mounted). The Bridge key signs outbound bridge calls instead of travelling as a Bearer header (ADR 0024).

Because bridges are third-party consumers, a problem's `type` is a dereferenceable URI, `<PROBLEM_BASE_URL>/problems/<code-with-dashes>`, and the API serves a short page per code at `GET /problems/{code}`. `PROBLEM_BASE_URL` defaults to `BETTER_AUTH_URL`, the API's own public origin. Clients branch on `code`, never on `type`.

Rejected: development-only docs (bridges would lose the contract in production), and a separate spec holding only the ingest routes (two documents to keep in step for no gain; the admin routes it would hide still need a session to call).
