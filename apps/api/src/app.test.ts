import {
    context,
    propagation,
    SpanKind,
    SpanStatusCode,
    trace,
} from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { W3CTraceContextPropagator } from "@opentelemetry/core";
import {
    InMemorySpanExporter,
    SimpleSpanProcessor,
    TracerProvider,
} from "@opentelemetry/sdk-trace";
import type { Db } from "@propfirmcore/db";
import { injectLink } from "@propfirmcore/telemetry";
import type { Resolver } from "awilix";
import { asValue } from "awilix";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { BrokerSecrets } from "@/modules/brokers/index.ts";
import { defaultFirmPath, loadFirmFromPath } from "@/modules/firm/index.ts";
import type { Auth } from "@/shared/auth.ts";
import { createApp } from "./app.ts";
import type { Cradle } from "./container.ts";
import { createAppContainer } from "./container.ts";

const specPattern = /"pattern":"(?<p>(?:[^"\\]|\\.)*)"/gu;
const flagSuffix = /\/[a-z]+$/u;
const camelCaseId = /^[a-z]+[A-Za-z]*$/u;

const auth = {
    handler: () => new Response("not found", { status: 404 }),
    api: {
        getSession: async () => null,
        // The apiKey plugin: Bearer "secret" is the loopback Broker's Ingest key.
        verifyApiKey: async ({ body }: { body: { key: string } }) =>
            body.key === "secret"
                ? { valid: true, key: { id: "key_1", referenceId: "loopback" } }
                : { valid: false, key: null },
        generateOpenAPISchema: async () => ({
            paths: { "/sign-in/email": { post: {} } },
        }),
    },
} as unknown as Auth;

function secretsOf(keys: Record<string, string>): BrokerSecrets {
    return new Map(
        Object.entries(keys).map(([id, k]) => [
            id,
            { hasIngestKey: Boolean(k), bridgeKey: null },
        ])
    );
}

const firm = loadFirmFromPath(defaultFirmPath());

/** The app on a container with stub infra; `over` replaces registrations. */
function app(over: { [K in keyof Cradle]?: Resolver<Cradle[K]> } = {}) {
    return createApp(
        createAppContainer().register({
            db: asValue({} as Db),
            auth: asValue(auth),
            firmHolder: asValue({ current: firm }),
            secrets: asValue(secretsOf({ loopback: "secret" })),
            ...over,
        })
    );
}

describe("api", () => {
    it("health", async () => {
        const res = await app().request("/health");
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            ok: true,
            version: expect.any(String),
        });
    });

    it("ready pings the database", async () => {
        const up = app({
            db: asValue({ execute: async () => [] } as unknown as Db),
        });
        expect((await up.request("/ready")).status).toBe(200);
        const down = app({
            db: asValue({
                execute: () => Promise.reject(new Error("down")),
            } as unknown as Db),
        });
        expect((await down.request("/ready")).status).toBe(503);
    });

    it("errors are problem+json with the request id as instance", async () => {
        const res = await app().request("/v1/auth/me");
        expect(res.status).toBe(401);
        expect(res.headers.get("content-type")).toBe(
            "application/problem+json"
        );
        const id = res.headers.get("x-request-id");
        expect(id).toBeTruthy();
        expect(await res.json()).toEqual({
            type: "http://localhost:3000/problems/unauthorized",
            title: "Unauthorized",
            status: 401,
            instance: id,
            code: "unauthorized",
        });
    });

    it("problem types dereference to a page", async () => {
        const a = app({ problemBaseUrl: asValue("https://api.example.com/") });
        const res = await a.request("/v1/payouts", { method: "DELETE" });
        expect((await res.json()).type).toBe(
            "https://api.example.com/problems/method-not-allowed"
        );
        const page = await a.request("/problems/method-not-allowed");
        expect(page.status).toBe(200);
        expect(await page.text()).toContain("405 Method Not Allowed");
        const known = await a.request("/problems/last-admin");
        expect(await known.text()).toContain("409 Conflict");
    });

    it("405 with Allow for a wrong method on a known path", async () => {
        const res = await app().request("/v1/payouts", { method: "DELETE" });
        expect(res.status).toBe(405);
        expect(res.headers.get("content-type")).toBe(
            "application/problem+json"
        );
        expect(res.headers.get("allow")?.split(", ").sort()).toEqual([
            "GET",
            "HEAD",
            "OPTIONS",
        ]);
        expect(((await res.json()) as { code: string }).code).toBe(
            "method_not_allowed"
        );
        const approve = await app().request("/v1/payouts/p1/approve", {
            method: "GET",
        });
        expect(approve.status).toBe(405);
        expect(approve.headers.get("allow")).toContain("POST");
        const health = await app().request("/health", { method: "POST" });
        expect(health.status).toBe(405);
        const unknown = await app().request("/v1/nope", { method: "DELETE" });
        expect(unknown.status).toBe(404);
    });

    it("415 for a JSON route sent another Content-Type", async () => {
        const url = "/v1/ingest/trading-accounts/acc_1/snapshots";
        const bearer = { authorization: "Bearer secret" };
        const text = await app().request(url, {
            method: "POST",
            headers: { ...bearer, "content-type": "text/plain" },
            body: "{}",
        });
        expect(text.status).toBe(415);
        expect(((await text.json()) as { code: string }).code).toBe(
            "unsupported_media_type"
        );
        const none = await app().request(url, {
            method: "POST",
            // A Blob without a type sends no Content-Type.
            headers: { ...bearer, "content-length": "2" },
            body: new Blob(["{}"]),
        });
        expect(none.status).toBe(415);
    });

    it("honors a sent X-Request-Id", async () => {
        const res = await app().request("/v1/auth/me", {
            headers: { "x-request-id": "req-123" },
        });
        expect(res.headers.get("x-request-id")).toBe("req-123");
        expect(((await res.json()) as { instance: string }).instance).toBe(
            "req-123"
        );
    });

    it("validation failures are 422 with errors", async () => {
        const res = await app().request(
            "/v1/ingest/trading-accounts/a1/snapshots",
            {
                method: "POST",
                headers: {
                    authorization: "Bearer secret",
                    "content-type": "application/json",
                    // No Idempotency-Key, so the middleware skips the DB.
                },
                body: JSON.stringify({ equity: "lots" }),
            }
        );
        expect(res.status).toBe(422);
        const body = (await res.json()) as {
            code: string;
            errors: { path: string; message: string }[];
        };
        expect(body.code).toBe("validation_failed");
        expect(body.errors.map((e) => e.path)).toContain("idempotency-key");
    });

    it("unknown routes are a 404 problem", async () => {
        const res = await app().request("/v1/nope");
        expect(res.status).toBe(404);
        expect(((await res.json()) as { code: string }).code).toBe("not_found");
    });

    it("auth errors are reshaped as problems", async () => {
        const res = await app().request("/v1/auth/sign-in/email", {
            method: "POST",
        });
        expect(res.status).toBe(404);
        expect(res.headers.get("content-type")).toBe(
            "application/problem+json"
        );
        const id = res.headers.get("x-request-id");
        expect(id).toBeTruthy();
        expect(((await res.json()) as { instance: string }).instance).toBe(id);
    });

    it("documents every route: operationId, summary, one tag, errors", async () => {
        const spec = (await (await app().request("/openapi.json")).json()) as {
            paths: Record<
                string,
                Record<
                    string,
                    {
                        operationId?: string;
                        summary?: string;
                        tags?: string[];
                        responses: Record<
                            string,
                            { content?: Record<string, unknown> }
                        >;
                    }
                >
            >;
        };
        const ids: string[] = [];
        for (const [path, item] of Object.entries(spec.paths)) {
            // Better Auth documents its own routes.
            if (path.startsWith("/auth/") && path !== "/auth/me") {
                continue;
            }
            for (const [method, op] of Object.entries(item)) {
                const where = `${method} ${path}`;
                expect(op.operationId, where).toMatch(camelCaseId);
                expect(op.summary, where).toBeTruthy();
                expect(op.tags, where).toHaveLength(1);
                const errors = Object.entries(op.responses).filter(
                    ([code]) => Number(code) >= 400
                );
                expect(errors.length, where).toBeGreaterThan(0);
                for (const [, res] of errors) {
                    expect(Object.keys(res.content ?? {}), where).toEqual([
                        "application/problem+json",
                    ]);
                }
                ids.push(op.operationId ?? "");
            }
        }
        expect(new Set(ids).size).toBe(ids.length);
    });

    it("documents patterns as bare regex sources, without flags", async () => {
        const text = await (await app().request("/openapi.json")).text();
        const patterns = [...text.matchAll(specPattern)].map(
            (m) => JSON.parse(`"${m.groups?.p ?? ""}"`) as string
        );
        expect(patterns.length).toBeGreaterThan(0);
        // Zod leaks a regex's flags into the source as "/u"; clients then reject the pattern.
        expect(patterns.filter((p) => flagSuffix.test(p))).toEqual([]);
    });

    it("CORS allows only listed origins, with credentials", async () => {
        const cors = app({
            corsOrigins: asValue(["http://localhost:5173"]),
        });
        const ok = await cors.request("/v1/auth/me", {
            method: "OPTIONS",
            headers: {
                origin: "http://localhost:5173",
                "access-control-request-method": "POST",
            },
        });
        expect(ok.headers.get("access-control-allow-origin")).toBe(
            "http://localhost:5173"
        );
        expect(ok.headers.get("access-control-allow-credentials")).toBe("true");
        expect(ok.headers.get("access-control-allow-headers")).toContain(
            "Idempotency-Key"
        );
        const get = await cors.request("/health", {
            headers: { origin: "http://localhost:5173" },
        });
        expect(get.headers.get("access-control-expose-headers")).toContain(
            "X-Request-Id"
        );
        const evil = await cors.request("/v1/auth/me", {
            method: "OPTIONS",
            headers: {
                origin: "https://evil.example",
                "access-control-request-method": "POST",
            },
        });
        expect(evil.headers.get("access-control-allow-origin")).toBeNull();
    });

    it("serves routes only under /v1", async () => {
        expect((await app().request("/trading-accounts")).status).toBe(404);
    });

    it("serves the docs", async () => {
        const res = await app().request("/docs");
        expect(res.status).toBe(200);
        expect(res.headers.get("content-type")).toContain("text/html");
    });

    it("ingest without key is 401", async () => {
        const res = await app().request("/v1/ingest/trading-accounts/a1");
        expect(res.status).toBe(401);
    });

    it("ingest with a wrong bearer key is 401", async () => {
        const res = await app().request("/v1/ingest/trading-accounts/a1", {
            headers: { authorization: "Bearer nope" },
        });
        expect(res.status).toBe(401);
    });

    it("ingest no longer reads X-Api-Key", async () => {
        const res = await app().request("/v1/ingest/trading-accounts/a1", {
            headers: { "x-api-key": "secret" },
        });
        expect(res.status).toBe(401);
    });

    it("webhook unknown provider is 404", async () => {
        const res = await app().request("/v1/payment-webhooks/nope", {
            method: "POST",
            body: "{}",
        });
        expect(res.status).toBe(404);
    });

    it("manual takes no webhook: 404", async () => {
        const res = await app().request("/v1/payment-webhooks/manual", {
            method: "POST",
            body: "{}",
        });
        expect(res.status).toBe(404);
    });

    it("the apiKey plugin's own routes are not mounted", async () => {
        const open = { ...auth, handler: async () => Response.json({}) };
        const res = await app({ auth: asValue(open as Auth) }).request(
            "/v1/auth/api-key/create",
            { method: "POST" }
        );
        expect(res.status).toBe(404);
    });

    it("406 when Accept rules out JSON", async () => {
        const html = await app().request("/v1/auth/me", {
            headers: { accept: "text/html" },
        });
        expect(html.status).toBe(406);
        expect((await html.json()).code).toBe("not_acceptable");
        const statuses = await Promise.all(
            ["application/json", "*/*", "text/html, */*;q=0.1"].map(
                async (accept) =>
                    (
                        await app().request("/v1/auth/me", {
                            headers: { accept },
                        })
                    ).status
            )
        );
        expect(statuses).toEqual([401, 401, 401]);
    });

    it("old webhook path is gone", async () => {
        const res = await app().request("/v1/checkout/webhook/manual", {
            method: "POST",
            body: "{}",
        });
        expect(res.status).toBe(404);
    });

    it("me without session is 401", async () => {
        const res = await app().request("/v1/auth/me");
        expect(res.status).toBe(401);
    });

    it("trading accounts without session is 401", async () => {
        const res = await app().request("/v1/trading-accounts");
        expect(res.status).toBe(401);
    });

    it("serves openapi", async () => {
        const res = await app().request("/openapi.json");
        expect(res.status).toBe(200);
        const spec = (await res.json()) as {
            paths: Record<string, unknown>;
            servers?: { url: string }[];
        };
        expect(spec.servers?.[0]?.url).toBe("/v1");
        expect(spec.paths["/ingest/trading-accounts"]).toBeUndefined();
        expect(
            spec.paths["/ingest/trading-accounts/{id}/snapshots"]
        ).toBeTruthy();
        expect(spec.paths["/ingest/trading-accounts/{id}/fills"]).toBeTruthy();
        expect(spec.paths["/trading-accounts"]).toBeTruthy();
        expect(spec.paths["/payouts"]).toBeTruthy();
        expect(spec.paths["/payouts/{id}/approve"]).toBeTruthy();
        expect(spec.paths["/products"]).toBeTruthy();
        expect(spec.paths["/firm"]).toBeTruthy();
        expect(spec.paths["/auth/me"]).toBeTruthy();
        expect(spec.paths["/users/{id}/kyc"]).toBeTruthy();
        expect(spec.paths["/me"]).toBeUndefined();
        expect(spec.paths["/payment-webhooks/{provider}"]).toBeTruthy();
        expect(spec.paths["/stats"]).toBeTruthy();
        expect(spec.paths["/stats/overview"]).toBeUndefined();
        expect(spec.paths["/auth/sign-in/email"]).toBeTruthy();
    });
});

describe("GET /v1/firm/brand picks the Brand from the host", () => {
    const branded = {
        current: {
            ...firm,
            brands: [
                { ...firm.brands[0], hosts: ["acme.test"] },
                {
                    id: "beta",
                    name: "Beta",
                    hosts: ["beta.test"],
                    listed: true,
                    defaultMode: "dark" as const,
                },
            ],
        },
    };
    const get = async (headers: Record<string, string>, trustProxy = false) => {
        const r = await app({
            firmHolder: asValue(branded),
            trustProxy: asValue(trustProxy),
        }).request("/v1/firm/brand", { headers });
        return {
            vary: r.headers.get("vary"),
            body: (await r.json()) as {
                name: string;
                firmName: string | null;
                siblings: { name: string; url: string }[];
            },
        };
    };

    it("serves the Brand that lists the host, naming the Firm", async () => {
        const { body, vary } = await get({ host: "beta.test:443" });
        expect(body.name).toBe("Beta");
        expect(body.firmName).toBe(firm.name);
        expect(body.siblings).toEqual([]);
        expect(vary).toContain("Host, X-Forwarded-Host");
    });

    it("serves the default Brand for an unknown host, with listed siblings", async () => {
        const { body } = await get({ host: "unknown.test" });
        expect(body.name).toBe(firm.brands[0].name);
        expect(body.firmName).toBeNull();
        expect(body.siblings).toEqual([
            { name: "Beta", url: "https://beta.test" },
        ]);
    });

    it("reads X-Forwarded-Host only behind a trusted proxy", async () => {
        const headers = { host: "api:3000", "x-forwarded-host": "beta.test" };
        expect((await get(headers)).body.name).toBe(firm.brands[0].name);
        expect((await get(headers, true)).body.name).toBe("Beta");
    });
});

describe("better auth errors", () => {
    const authWith = (res: Response) =>
        app({ auth: asValue({ ...auth, handler: async () => res } as Auth) });

    it("a schema failure is a 422 with errors[]", async () => {
        const res = await authWith(
            Response.json(
                {
                    code: "VALIDATION_ERROR",
                    message:
                        "[body.email] Invalid email address; [body.password] Too small",
                },
                { status: 400 }
            )
        ).request("/v1/auth/sign-in/email", { method: "POST" });
        expect(res.status).toBe(422);
        expect(res.headers.get("content-type")).toBe(
            "application/problem+json"
        );
        expect(await res.json()).toMatchObject({
            code: "validation_failed",
            errors: [
                { path: "email", message: "Invalid email address" },
                { path: "password", message: "Too small" },
            ],
        });
    });

    it("a 429 sends Retry-After", async () => {
        const res = await authWith(
            Response.json(
                { message: "Too many requests" },
                { status: 429, headers: { "X-Retry-After": "12" } }
            )
        ).request("/v1/auth/sign-in/email", { method: "POST" });
        expect(res.status).toBe(429);
        expect(res.headers.get("retry-after")).toBe("12");
    });
});

describe("wide event", () => {
    const spans = new InMemorySpanExporter();
    const provider = new TracerProvider({
        spanProcessors: [new SimpleSpanProcessor({ exporter: spans })],
    });
    // SimpleSpanProcessor exports asynchronously; flush before reading.
    const roots = async () => {
        await provider.forceFlush();
        return spans
            .getFinishedSpans()
            .filter((s) => s.kind === SpanKind.SERVER);
    };

    beforeAll(() => {
        context.setGlobalContextManager(
            new AsyncLocalStorageContextManager().enable()
        );
        propagation.setGlobalPropagator(new W3CTraceContextPropagator());
        trace.setGlobalTracerProvider(provider);
    });
    beforeEach(() => spans.reset());
    afterAll(() => {
        trace.disable();
        propagation.disable();
        context.disable();
    });

    it("emits one root event with the baseline fields", async () => {
        const res = await app().request("/v1/auth/me", {
            headers: { "x-client-platform": "web", cookie: "secret=1" },
        });
        const [root, ...rest] = await roots();
        expect(rest).toEqual([]);
        expect(root.attributes).toMatchObject({
            "http.request.method": "GET",
            "http.route": "/v1/auth/me",
            "http.response.status_code": 401,
            "app.request.id": res.headers.get("x-request-id"),
            "app.api.operation_id": "getMe",
            "app.slo.class": "interactive",
            "app.client.platform": "web",
        });
        // Privacy: no cookies, no non-allowlisted headers.
        expect(JSON.stringify(root.attributes)).not.toContain("secret=1");
    });

    it("a job enqueued by a request carries its request id", async () => {
        const a = app();
        // What natsPublish puts in the message headers (linkHeaders).
        a.get("/probe", (c) => c.json(injectLink()));
        const res = await a.request("/probe", {
            headers: { "x-request-id": "req-9" },
        });
        expect(await res.json()).toMatchObject({
            "x-request-id": "req-9",
            traceparent: expect.any(String),
        });
    });

    it("falls back to the trace id for X-Request-Id", async () => {
        const traceId = "4bf92f3577b34da6a3ce929d0e0e4736";
        const res = await app().request("/health", {
            headers: { traceparent: `00-${traceId}-00f067aa0ba902b7-01` },
        });
        expect(res.headers.get("x-request-id")).toBe(traceId);
        expect((await roots())[0].spanContext().traceId).toBe(traceId);
    });

    it("a route outside the class map is standard", async () => {
        await app().request("/v1/ingest/trading-accounts/a1/snapshots", {
            method: "POST",
            headers: { authorization: "Bearer secret" },
        });
        const [root] = await roots();
        expect(root.attributes["app.slo.class"]).toBe("standard");
    });

    it("a request past the limit is a 504 problem with app.timeout", async () => {
        const slow = {
            ...auth,
            handler: () =>
                new Promise<Response>((r) =>
                    setTimeout(() => r(new Response("late")), 50)
                ),
        } as unknown as Auth;
        const res = await app({
            auth: asValue(slow),
            requestTimeoutMs: asValue(5),
        }).request("/v1/auth/sign-in/email", { method: "POST" });
        expect(res.status).toBe(504);
        expect(((await res.json()) as { code: string }).code).toBe("timeout");
        const [root] = await roots();
        expect(root.attributes["app.timeout"]).toBe(true);
    });

    it("a 4xx carries the problem code, not ERROR status", async () => {
        await app().request("/v1/auth/me");
        const [root] = await roots();
        expect(root.attributes["app.error.code"]).toBe("unauthorized");
        expect(root.attributes["error.type"]).toBe("401");
        expect(root.status.code).toBe(SpanStatusCode.UNSET);
    });

    it("a thrown error is ERROR with an exception and error.type", async () => {
        const res = await app().request("/v1/ingest/trading-accounts/a1", {
            headers: { authorization: "Bearer secret" },
        });
        expect(res.status).toBe(500);
        const [root] = await roots();
        expect(root.status.code).toBe(SpanStatusCode.ERROR);
        expect(root.attributes["error.type"]).toBe("TypeError");
        expect(root.attributes["app.error.code"]).toBe("internal_error");
        expect(root.attributes["app.auth.method"]).toBe("api_key");
        expect(root.attributes["app.broker.id"]).toBe("loopback");
        expect(root.attributes["app.api_key.id"]).toBe("key_1");
        expect(JSON.stringify(root.attributes)).not.toContain("secret");
        expect(root.events.map((e) => e.name)).toContain("exception");
    });
});
