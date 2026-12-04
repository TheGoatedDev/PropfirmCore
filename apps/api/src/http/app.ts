import { OpenAPIHono } from "@hono/zod-openapi";
import type { FirmConfig } from "@propfirmcore/config";
import type { Db } from "@propfirmcore/db";
import { cors } from "hono/cors";
import type { Auth } from "../auth/auth.ts";
import { mountAuth } from "../auth/http.ts";
import type { BrokerSecrets } from "../brokers/credentials.ts";
import { mountBrokerCredentials } from "../brokers/http.ts";
import { mountCheckout } from "../checkout/http.ts";
import { mountFirm } from "../firm/http.ts";
import type { IngestPublish } from "../ingest/bus.ts";
import { mountIngest } from "../ingest/http.ts";
import { mountKyc } from "../kyc/http.ts";
import { log } from "../logger.ts";
import { mountPayouts } from "../payouts/http.ts";
import { mountRoles } from "../roles/http.ts";
import { mountStats } from "../stats/http.ts";
import { mountTradingAccounts } from "../trading-accounts/http.ts";
import { mountUsers } from "../users/http.ts";
import { openApiInfo, withAuthOpenAPI } from "./openapi.ts";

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
