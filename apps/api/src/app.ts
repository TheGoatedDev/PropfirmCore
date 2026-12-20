import { httpInstrumentationMiddleware } from "@hono/otel";
import { OpenAPIHono } from "@hono/zod-openapi";
import { normalizeHost } from "@propfirmcore/contracts/brand";
import { event } from "@propfirmcore/telemetry";
import { Scalar } from "@scalar/hono-api-reference";
import { asValue } from "awilix";
import { sql } from "drizzle-orm";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { requestId } from "hono/request-id";
import { timeout } from "hono/timeout";
import type { AppContainer, AppEnv } from "@/container.ts";
import {
    mountAffiliates,
    mountAffiliatesAdmin,
} from "@/modules/affiliates/index.ts";
import { mountAuth } from "@/modules/auth/index.ts";
import { mountBrokerCredentials } from "@/modules/brokers/index.ts";
import { mountCheckout } from "@/modules/checkout/index.ts";
import { mountFirm } from "@/modules/firm/index.ts";
import { mountIngest } from "@/modules/ingest/index.ts";
import { mountKyc } from "@/modules/kyc/index.ts";
import {
    mountDestinations,
    mountPayoutRails,
    mountPayouts,
} from "@/modules/payouts/index.ts";
import { mountRoles } from "@/modules/roles/index.ts";
import { mountStats } from "@/modules/stats/index.ts";
import { mountTradingAccounts } from "@/modules/trading-accounts/index.ts";
import { mountUsers } from "@/modules/users/index.ts";
import { idempotency } from "@/shared/idempotency.ts";
import { openApiInfo, withAuthOpenAPI } from "@/shared/openapi.ts";
import { defaultHook, onError, problemResponse } from "@/shared/problem.ts";
import { problemPage } from "@/shared/problem-pages.ts";
import {
    notFoundOrMethodNotAllowed,
    requireAcceptableJson,
    requireDeclaredMediaType,
    validateResponses,
} from "@/shared/route-guards.ts";
import { operationIds, traceIdOrUuid, wideEvent } from "@/shared/wide-event.ts";

export function createApp(container: AppContainer) {
    const app = new OpenAPIHono<AppEnv>({ defaultHook });
    const v1 = new OpenAPIHono<AppEnv>({ defaultHook });
    app.onError(onError);
    v1.onError(onError);
    const missing = notFoundOrMethodNotAllowed(app);
    app.notFound(missing);
    v1.notFound(missing);

    // The server span is the wide event; allowlisted headers only, no query.
    app.use(
        "*",
        httpInstrumentationMiddleware({
            captureRequestHeaders: [
                "user-agent",
                "content-type",
                "content-length",
            ],
            getUrlFull: (c) => {
                const url = new URL(c.req.url);
                return `${url.origin}${url.pathname}`;
            },
        })
    );
    // Before wideEvent, so the id is on the event (and on jobs it enqueues).
    app.use("*", requestId({ generator: traceIdOrUuid }));
    app.use("*", wideEvent(operationIds(v1 as never, "/v1")));
    // Raw responses (Better Auth) skip c.header, so stamp the final one too.
    app.use("*", async (c, next) => {
        await next();
        c.res.headers.set("X-Request-Id", c.get("requestId"));
    });

    // One scope per request: services see one Firm config throughout.
    app.use("*", async (c, next) => {
        const scope = container.createScope();
        const header = container.cradle.trustProxy
            ? (c.req.header("x-forwarded-host")?.split(",")[0] ??
              c.req.header("host"))
            : c.req.header("host");
        const host = normalizeHost(header);
        scope.register({ host: asValue(host) });
        const { brand } = scope.cradle;
        event.set({
            "app.brand.id": brand.id,
            "app.brand.host_match":
                host && brand.hosts.includes(host) ? "hit" : "default",
        });
        c.set("scope", scope);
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
                "If-Match",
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
        })
    );

    v1.openAPIRegistry.registerComponent("securitySchemes", "ingestKey", {
        type: "http",
        scheme: "bearer",
        description:
            "A Broker's Ingest key, sent as Authorization: Bearer <key>. Admins rotate it.",
    });

    // Probes sit outside /v1 and the spec. /health checks no dependencies.
    // version is the image commit (api.Dockerfile): a deploy waits for it.
    app.get("/health", (c) =>
        c.json({ ok: true, version: process.env.GIT_SHA ?? "unknown" })
    );
    app.get("/ready", async (c) => {
        try {
            await c.var.scope.cradle.db.execute(sql`select 1`);
        } catch (err) {
            event.exception(err);
            return problemResponse(
                c,
                503,
                "not_ready",
                "Database unreachable."
            );
        }
        return c.json({ ok: true });
    });

    // Outermost in /v1. The handler keeps running; Idempotency-Key retries
    // see 409 until it finishes.
    v1.use(
        "*",
        timeout(container.cradle.requestTimeoutMs, () => {
            event.set({ "app.timeout": true });
            return new HTTPException(504, {
                message: "The request took too long.",
            });
        })
    );
    // Innermost on the way out: check what the handler returned.
    v1.use(
        "*",
        validateResponses(v1 as never, "/v1", container.cradle.strictResponses)
    );
    v1.use("*", requireAcceptableJson());
    v1.use("*", requireDeclaredMediaType(v1 as never, "/v1"));
    v1.use("*", idempotency());
    mountAuth(v1);
    mountFirm(v1);
    mountBrokerCredentials(v1);
    mountCheckout(v1);
    mountTradingAccounts(v1);
    mountPayouts(v1);
    mountDestinations(v1);
    mountPayoutRails(v1);
    mountKyc(v1);
    mountUsers(v1);
    mountRoles(v1);
    mountStats(v1);
    mountIngest(v1);
    mountAffiliates(v1);
    mountAffiliatesAdmin(v1);
    app.route("/v1", v1);

    // Public: broker bridges are third-party consumers (ADR 0016).
    app.get("/openapi.json", async (c) => {
        const spec = v1.getOpenAPIDocument(openApiInfo);
        return c.json(
            await withAuthOpenAPI(spec as never, container.cradle.auth as never)
        );
    });
    app.get("/docs", Scalar({ url: "/openapi.json" }));
    // Problem `type` URIs dereference here.
    app.get("/problems/:code", problemPage);

    return app;
}
