# One wide event per unit of work; Postgres spans by wrapper

Logs were per-call lines with no shared request context, so a slow or failed request needed several searches to explain.

The API and worker emit one OpenTelemetry root span per unit of work: per HTTP request (`@hono/otel` owns it) and per NATS message (`job <subject>`, linked to the publishing request). Code adds fields with `event.set`, typed by the registry in `packages/telemetry/src/fields.ts`; only listed keys compile. Export is plain OTLP from `OTEL_*` env, nothing is exported without an endpoint, and the backend is still a per-project choice. SLOs and burn-rate runbooks live in `docs/slo.md` and `docs/runbooks/`.

Drizzle runs on node-postgres (`pg` Pool), so `@opentelemetry/instrumentation-pg`, part of the auto-instrumentations, makes a client span per query with the parametrized text and no parameter values (`enhancedDatabaseReporting` stays off). An earlier version used postgres.js with a hand-written Drizzle wrapper for the spans; switching to `pg` removed it. LISTEN/NOTIFY uses a dedicated `pg.Client` per channel that reconnects (`createDb().listen`).

Rejected: switching the driver to `pg` for its instrumentation, and keeping per-request pino lines beside the span (pino stays for startup and process-level lines, with trace ids attached).
