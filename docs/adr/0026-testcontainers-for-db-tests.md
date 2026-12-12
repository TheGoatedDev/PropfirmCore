# Integration tests use Testcontainers Postgres, not PGlite

The default for Drizzle tests is PGlite, with Testcontainers only when a test needs real Postgres. Here the integration and E2E suites start the API and the worker as separate processes (`packages/test-utils`), which talk to the database over TCP and use LISTEN/NOTIFY across processes (ADR 0006, 0023). PGlite runs inside one process, so it cannot serve both. The suites also need NATS in a container anyway (ADR 0002).

Unit tests stay free of a database: repos and queries are covered by the integration suite.

Rejected: PGlite behind `pglite-socket` (a second Postgres implementation to trust for LISTEN/NOTIFY and row locks, ADR 0003), and PGlite for unit-level repo tests (a third test layer for code the integration suite already covers).
