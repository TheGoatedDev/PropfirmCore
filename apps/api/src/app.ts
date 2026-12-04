import { OpenAPIHono } from "@hono/zod-openapi";
import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type { Db } from "@propfirmcore/db";
import { cors } from "hono/cors";
import { mountAuth } from "@/modules/auth/index.ts";
import type { BrokerSecrets } from "@/modules/brokers/index.ts";
import { mountBrokerCredentials } from "@/modules/brokers/index.ts";
import { mountCheckout } from "@/modules/checkout/index.ts";
import { mountFirm } from "@/modules/firm/index.ts";
import type { IngestPublish } from "@/modules/ingest/index.ts";
import { mountIngest } from "@/modules/ingest/index.ts";
import { mountKyc } from "@/modules/kyc/index.ts";
import { mountPayouts } from "@/modules/payouts/index.ts";
import { mountRoles } from "@/modules/roles/index.ts";
import { mountStats } from "@/modules/stats/index.ts";
import { mountTradingAccounts } from "@/modules/trading-accounts/index.ts";
import { mountUsers } from "@/modules/users/index.ts";
import type { Auth } from "@/shared/auth.ts";
import { log } from "@/shared/logger.ts";
import { openApiInfo, withAuthOpenAPI } from "@/shared/openapi.ts";

export type FirmHolder = {
    current: FirmConfig;
};

export type AppDeps = {
    secrets: BrokerSecrets;
    firm: FirmConfig;
    holder?: FirmHolder;
    db: Db;
    auth: Auth;
    publish: IngestPublish;
};

export function createApp(deps: AppDeps) {
    const app = new OpenAPIHono();

    app.use(
        "*",
        cors({
            origin: "http://localhost:8081",
            credentials: true,
        }),
    );

    app.use("*", async (c, next) => {
        if (c.req.path === "/health") return next();
        const t = performance.now();
        await next();
        log.info({
            method: c.req.method,
            path: c.req.path,
            status: c.res.status,
            ms: Math.round(performance.now() - t),
        });
    });

    app.openAPIRegistry.registerComponent("securitySchemes", "apiKey", {
        type: "apiKey",
        in: "header",
        name: "X-Api-Key",
    });

    app.get("/health", (c) => c.json({ ok: true }));

    mountAuth(app, deps);
    if (deps.holder) {
        mountFirm(app, { ...deps, holder: deps.holder });
        mountBrokerCredentials(app, { ...deps, holder: deps.holder });
    }
    mountCheckout(app, deps);
    mountTradingAccounts(app, deps);
    mountPayouts(app, deps);
    mountKyc(app, deps);
    mountUsers(app, deps);
    mountRoles(app, deps);
    mountStats(app, deps);
    mountIngest(app, deps);

    app.get("/openapi.json", async (c) => {
        const spec = app.getOpenAPIDocument(openApiInfo);
        return c.json(await withAuthOpenAPI(spec as never, deps.auth as never));
    });

    return app;
}
