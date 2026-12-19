import type { OpenAPIHono } from "@hono/zod-openapi";
import { isSpanContextValid, trace } from "@opentelemetry/api";
import { event, withRoot } from "@propfirmcore/telemetry";
import type { Context, Env, MiddlewareHandler } from "hono";
import { routePath } from "hono/route";
import { sloClassOf } from "./slo.ts";

/** The request id when the client sends none: the trace id, else a UUID. */
export function traceIdOrUuid(): string {
    const sc = trace.getActiveSpan()?.spanContext();
    return sc && isSpanContextValid(sc) ? sc.traceId : crypto.randomUUID();
}

/** "METHOD /v1/route/:id" → operationId, from the registered OpenAPI routes. */
export function operationIds(
    api: OpenAPIHono<Env>,
    prefix: string
): (c: Context) => string | undefined {
    let byRoute: Map<string, string> | undefined;
    return (c) => {
        byRoute ??= new Map(
            api.openAPIRegistry.definitions.flatMap((d) =>
                d.type === "route" && d.route.operationId
                    ? [
                          [
                              `${d.route.method.toUpperCase()} ${prefix}${d.route.path.replace(/\{(?<name>\w+)\}/gu, ":$<name>")}`,
                              d.route.operationId,
                          ] as const,
                      ]
                    : []
            )
        );
        return byRoute.get(`${c.req.method} ${routePath(c)}`);
    };
}

/**
 * Makes the @hono/otel server span the wide event: register right after it.
 * Sets the baseline request fields; handlers add the rest with event.set().
 */
export function wideEvent(
    operationIdOf: (c: Context) => string | undefined
): MiddlewareHandler {
    return async (c, next) => {
        const root = trace.getActiveSpan();
        if (!root) {
            return await next();
        }
        return await withRoot(root, async () => {
            event.set({
                "app.request.id": c.get("requestId"),
                "app.posthog.session_id": c.req.header("x-posthog-session-id"),
                "app.posthog.distinct_id": c.req.header(
                    "x-posthog-distinct-id"
                ),
                "app.client.version": c.req.header("x-client-version"),
                "app.client.platform": c.req.header("x-client-platform"),
            });
            try {
                await next();
            } finally {
                // Outcome fields go on before @hono/otel ends the span.
                const { status } = c.res;
                const operationId = operationIdOf(c);
                event.set({
                    "app.api.operation_id": operationId,
                    "app.slo.class": sloClassOf(operationId),
                    ...(status >= 400 && status < 500
                        ? { "error.type": String(status) }
                        : {}),
                });
            }
        });
    };
}
