# One wide event per unit of work; Postgres spans by wrapper

Logs were per-call lines with no shared request context, so a slow or failed request needed several searches to explain.

The API and worker emit one OpenTelemetry root span per unit of work: per HTTP request (`@hono/otel` owns it) and per NATS message (`job <subject>`, linked to the publishing request). Code adds fields with `event.set`, typed by the registry in `packages/telemetry/src/fields.ts`; only listed keys compile. Export is plain OTLP from `OTEL_*` env, nothing is exported without an endpoint, and the backend is still a per-project choice. SLOs and burn-rate runbooks live in `docs/slo.md` and `docs/runbooks/`.

postgres.js has no OTel instrumentation (`instrumentation-pg` covers only `pg`). `packages/db/src/tracing.ts` wraps Drizzle's `execute` and `all` in client spans with the parametrized query text, never the values. Replace it when an upstream postgres.js instrumentation ships.

Rejected: switching the driver to `pg` for its instrumentation, and keeping per-request pino lines beside the span (pino stays for startup and process-level lines, with trace ids attached).
