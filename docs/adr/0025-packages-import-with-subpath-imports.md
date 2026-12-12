# Packages import their own files with `#/`

The default is one alias, `@/*`, in every app and package. `packages/contracts` and `packages/access` use Node subpath imports (`"imports": { "#/*": "./src/*" }`) for their own files instead.

The API runs its TypeScript source with `tsx`, which reads `paths` from the API's own `tsconfig.json` only. An `@/shared/...` import inside `packages/contracts` resolves against `apps/api/src` there and fails with `ERR_MODULE_NOT_FOUND`. `#/` is resolved by Node from the package's own `package.json`, so it works the same under tsx, Vite and Vitest. Apps keep `@/*`.

Rejected: relative `../` imports in packages (the chains the alias exists to avoid), and building the packages before the API runs (a build step for every change).
