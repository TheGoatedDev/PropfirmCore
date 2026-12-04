import { OpenAPIHono } from "@hono/zod-openapi";
import { Scalar } from "@scalar/hono-api-reference";
import { sql } from "drizzle-orm";
import { cors } from "hono/cors";
import { requestId } from "hono/request-id";
import type { AppContainer, AppEnv } from "@/container.ts";
import { mountAuth } from "@/modules/auth/index.ts";
import { mountBrokerCredentials } from "@/modules/brokers/index.ts";
import { mountCheckout } from "@/modules/checkout/index.ts";
import { mountFirm } from "@/modules/firm/index.ts";
import { mountIngest } from "@/modules/ingest/index.ts";
import { mountKyc } from "@/modules/kyc/index.ts";
import { mountPayouts } from "@/modules/payouts/index.ts";
import { mountRoles } from "@/modules/roles/index.ts";
import { mountStats } from "@/modules/stats/index.ts";
import { mountTradingAccounts } from "@/modules/trading-accounts/index.ts";
import { mountUsers } from "@/modules/users/index.ts";
import { idempotency } from "@/shared/idempotency.ts";
import { log } from "@/shared/logger.ts";
import { openApiInfo, withAuthOpenAPI } from "@/shared/openapi.ts";
import {
    defaultHook,
    notFound,
    onError,
    problemResponse,
} from "@/shared/problem.ts";

const probes = new Set(["/health", "/ready"]);

/** Trace id from W3C traceparent, so an error report leads to the trace. */
export function traceIdOf(traceparent: string | undefined): string | undefined {
    const id = traceparent?.split("-")[1];
    return id && /^[0-9a-f]{32}$/.test(id) && !/^0+$/.test(id) ? id : undefined;
}

export function createApp(container: AppContainer) {
    const app = new OpenAPIHono<AppEnv>({ defaultHook });
    const v1 = new OpenAPIHono<AppEnv>({ defaultHook });
    app.onError(onError);
    v1.onError(onError);
    app.notFound(notFound);
    v1.notFound(notFound);

    // Raw responses (Better Auth) skip c.header, so stamp the final one too.
    app.use("*", async (c, next) => {
        await next();
        c.res.headers.set("X-Request-Id", c.get("requestId"));
    });
    app.use(
        "*",
        requestId({
            generator: (c) =>
                traceIdOf(c.req.header("traceparent")) ?? crypto.randomUUID(),
        }),
    );

    // One scope per request: services see one Firm config throughout.
    app.use("*", async (c, next) => {
        c.set("scope", container.createScope());
        await next();
    });

    const origins = new Set(container.cradle.corsOrigins);
    app.use(
        "*",
        cors({
            origin: (origin) => (origins.has(origin) ? origin : null),
            credentials: true,
            allowMethods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"],
            // Content-Type and Authorization carry JSON bodies and bearer keys.
            allowHeaders: [
                "Content-Type",
                "Authorization",
                "Idempotency-Key",
                "X-Request-Id",
                "X-PostHog-Session-ID",
                "X-PostHog-Distinct-ID",
                "X-Client-Version",
                "X-Client-Platform",
            ],
            exposeHeaders: [
                "X-Request-Id",
                "Location",
                "Retry-After",
                "ETag",
                "RateLimit",
                "RateLimit-Policy",
            ],
        }),
    );

    app.use("*", async (c, next) => {
        if (probes.has(c.req.path)) return next();
        const t = performance.now();
        await next();
        log.info({
            method: c.req.method,
            path: c.req.path,
            status: c.res.status,
            ms: Math.round(performance.now() - t),
        });
    });

    v1.openAPIRegistry.registerComponent("securitySchemes", "ingestKey", {
        type: "http",
        scheme: "bearer",
        description:
            "A Broker's Ingest key, sent as Authorization: Bearer <key>. Admins rotate it.",
    });

    // Probes sit outside /v1 and the spec. /health checks no dependencies.
    app.get("/health", (c) => c.json({ ok: true }));
    app.get("/ready", async (c) => {
        try {
            await c.var.scope.cradle.db.execute(sql`select 1`);
        } catch (err) {
            log.error({ err }, "ready");
            return problemResponse(
                c,
                503,
                "not_ready",
                "Database unreachable.",
            );
        }
        return c.json({ ok: true });
    });

    v1.use("*", idempotency());
    mountAuth(v1);
    mountFirm(v1);
    mountBrokerCredentials(v1);
    mountCheckout(v1);
    mountTradingAccounts(v1);
    mountPayouts(v1);
    mountKyc(v1);
    mountUsers(v1);
    mountRoles(v1);
    mountStats(v1);
    mountIngest(v1);
    app.route("/v1", v1);

    // Public: broker bridges are third-party consumers (ADR 0016).
    app.get("/openapi.json", async (c) => {
        const spec = v1.getOpenAPIDocument(openApiInfo);
        return c.json(
            await withAuthOpenAPI(
                spec as never,
                container.cradle.auth as never,
            ),
        );
    });
    app.get("/docs", Scalar({ url: "/openapi.json" }));

    return app;
}
