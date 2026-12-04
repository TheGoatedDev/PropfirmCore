import { readFileSync, writeFileSync } from "node:fs";
import { loadFirmConfig } from "@propfirmcore/contracts/firm";
import type { Db } from "@propfirmcore/db";
import { createApp } from "@/app.ts";
import { brokerSecrets } from "@/modules/brokers/index.ts";
import { noopIngestPublish } from "@/modules/ingest/index.ts";
import { createAuth } from "@/shared/auth.ts";

const firm = loadFirmConfig(
    readFileSync(
        new URL("../../../packages/config/firm.example.json", import.meta.url),
        "utf8",
    ),
);

const auth = createAuth({} as Db, {
    secret: "export-openapi-secret-32-chars-min",
    baseURL: "http://localhost:3000",
});

const app = createApp({
    secrets: brokerSecrets,
    firm,
    holder: { current: firm },
    db: {} as Db,
    auth,
    publish: noopIngestPublish,
});

const res = await app.request("/openapi.json");
const spec = await res.json();

const out = new URL(
    "../../../packages/api-client/openapi.json",
    import.meta.url,
);
writeFileSync(out, `${JSON.stringify(spec, null, 4)}\n`);
console.log(`wrote ${out.pathname}`);
