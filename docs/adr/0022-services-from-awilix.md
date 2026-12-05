# Services resolve from an awilix container

Routes got an `AppDeps` bag and a firm holder through `mountX(app, deps)`, built their services by hand, and tests rebuilt the same wiring.

`apps/api/src/container.ts` builds one awilix container in `PROXY` mode with `strict: true`. `main.ts` and `worker.ts` register infrastructure (`db`, `auth`, `firmHolder`, `publish`); each module registers its scoped service factories from its `index.ts`. Each HTTP request gets a child scope on `c.var.scope`; each NATS message in the worker gets its own scope. Tests and `export-openapi.ts` register fakes or stubs with `asValue` on the same container.

Rejected: keeping `AppDeps` and hand wiring (grows with every module and cannot scope per request).
