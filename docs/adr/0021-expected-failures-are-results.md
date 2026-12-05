# Expected failures are neverthrow Results

Services reported outcomes callers must handle, such as `last_admin`, `kyc_required` or `frozen`, through ad hoc `{ ok: false }` or status shapes, and routes mapped those strings to HTTP errors in a table of their own.

Services, repos that write, and the `packages/access` permission checks return `Result` or `ResultAsync` from `neverthrow` for expected failures. An error is a snake_case code, which is also the problem+json `code`. One table in `apps/api/src/shared/errors.ts` maps each code to its status and default detail. Routes call `orProblem(result)`, which returns the value or throws the matching Problem for `app.onError`. Multi-step flows compose with `safeTry` and `yield*`.

Unexpected failures still throw: invariant breaks, driver errors, bridge adapter throws (services turn those into `bridge_failed`). Read-only lookups return `undefined` for a missing row and the route answers 404; a missing row is not a service failure.

Rejected: keeping ad hoc `{ ok: false }` shapes (no composition, a mapping per route), and throwing typed error classes (the failure set is invisible in signatures).
