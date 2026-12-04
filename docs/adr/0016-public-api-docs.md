# The API spec and docs are public

Broker bridges call the ingest API (`/v1/ingest/*`) with an Ingest key, and outbound webhook bridges receive our Bridge key. Those bridges are written and run by brokers, not by us, so the API has third-party consumers. They need the contract without asking us for a build.

`GET /openapi.json` and the Scalar reference at `GET /docs` are served in every environment, unauthenticated. Every route lives under `/v1`; the spec's server URL is `/v1`, so paths in it read without the prefix. `GET /health` and `GET /ready` sit outside `/v1` and outside the spec.

Ingest keys and Bridge keys travel as `Authorization: Bearer <key>`, the standard header for third-party API keys, in place of `X-Api-Key`. The spec documents the Ingest key as the `ingestKey` bearer scheme.

Errors stay `type: "about:blank"` for now. Dereferenceable problem type URIs need a public docs domain, and hosting is undecided; when one exists, switch `type` to `https://<domain>/problems/<code>`. Clients branch on `code` either way, so the switch is additive.

Rejected: development-only docs (bridges would lose the contract in production), and a separate spec holding only the ingest routes (two documents to keep in step for no gain; the admin routes it would hide still need a session to call).
