import { writeFileSync } from "node:fs";
import type { Db } from "@propfirmcore/db";
import { asValue } from "awilix";
import { createApp } from "@/app.ts";
import { createAppContainer } from "@/container.ts";
import { defaultFirmPath, loadFirmFromPath } from "@/modules/firm/index.ts";
import { createAuth } from "@/shared/auth.ts";

const firm = loadFirmFromPath(defaultFirmPath());

const db = {} as Db;
const auth = createAuth(db, {
    secret: "export-openapi-secret-32-chars-min",
    baseURL: "http://localhost:3000",
});

const app = createApp(
    createAppContainer().register({
        db: asValue(db),
        auth: asValue(auth),
        firmHolder: asValue({ current: firm }),
    }),
);

const res = await app.request("/openapi.json");
const spec = await res.json();

const out = new URL(
    "../../../packages/api-client/openapi.json",
    import.meta.url,
);
writeFileSync(out, `${JSON.stringify(spec, null, 4)}\n`);
console.log(`wrote ${out.pathname}`);
