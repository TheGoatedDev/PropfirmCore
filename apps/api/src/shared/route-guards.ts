import type { OpenAPIHono } from "@hono/zod-openapi";
import { event } from "@propfirmcore/telemetry";
import type { Context, Env, MiddlewareHandler } from "hono";
import { matchedRoutes } from "hono/route";
import { notFound, problemResponse } from "./problem.ts";

interface RouteInfo {
    method: string;
    path: string;
}

const toRegExp = (path: string) =>
    new RegExp(
        `^${path
            .replace(/[.+?^${}()|[\]\\]/gu, "\\$&")
            .replace(/:\w+/gu, "[^/]+")
            .replace(/\*/gu, ".*")}$`,
        "u"
    );

/** Methods some handler answers on `path`; middleware (ALL) does not count. */
export function allowedMethods(routes: RouteInfo[], path: string): string[] {
    const methods = new Set<string>();
    for (const r of routes) {
        if (r.method !== "ALL" && toRegExp(r.path).test(path)) {
            methods.add(r.method);
        }
    }
    if (methods.size === 0) {
        return [];
    }
    // Hono answers HEAD for GET routes; the CORS middleware answers OPTIONS.
    if (methods.has("GET")) {
        methods.add("HEAD");
    }
    methods.add("OPTIONS");
    return [...methods];
}

/** notFound handler: 405 with Allow when the path exists under another method. */
export function notFoundOrMethodNotAllowed(app: {
    routes: RouteInfo[];
}): (c: Context) => Response {
    return (c) => {
        const allow = allowedMethods(app.routes, c.req.path);
        if (allow.length === 0) {
            return notFound(c);
        }
        c.header("Allow", allow.join(", "));
        return problemResponse(
            c,
            405,
            "method_not_allowed",
            `${c.req.method} is not allowed on ${c.req.path}.`
        );
    };
}

/** 415 when a body is sent to a route in a media type its spec does not declare. */
export function requireDeclaredMediaType(
    api: OpenAPIHono<Env>,
    prefix: string
): MiddlewareHandler {
    let accepts: Map<string, string[]> | undefined;
    return async (c, next) => {
        accepts ??= new Map(
            api.openAPIRegistry.definitions.flatMap((d) => {
                const content =
                    d.type === "route" ? d.route.request?.body?.content : null;
                return d.type === "route" && content
                    ? [
                          [
                              `${d.route.method.toUpperCase()} ${prefix}${d.route.path.replace(/\{(?<name>\w+)\}/gu, ":$<name>")}`,
                              Object.keys(content),
                          ] as const,
                      ]
                    : [];
            })
        );
        const route = matchedRoutes(c)
            .filter((r) => r.method !== "ALL")
            .at(-1);
        const types = route && accepts.get(`${c.req.method} ${route.path}`);
        if (!types) {
            return await next();
        }
        const type = c.req
            .header("content-type")
            ?.split(";")[0]
            ?.trim()
            .toLowerCase();
        // Node gives every POST a body stream, so judge by the headers.
        const hasBody =
            type !== undefined ||
            Number(c.req.header("content-length") ?? 0) > 0 ||
            c.req.header("transfer-encoding") !== undefined;
        if (hasBody && !(type && types.includes(type))) {
            return problemResponse(
                c,
                415,
                "unsupported_media_type",
                `Send the body as ${types.join(" or ")}.`
            );
        }
        return await next();
    };
}

const produced = new Set([
    "*/*",
    "application/*",
    "application/json",
    "application/problem+json",
    "text/csv",
]);

/** 406 when Accept names none of the types /v1 routes answer in (JSON, and CSV for exports). */
export function requireAcceptableJson(): MiddlewareHandler {
    return async (c, next) => {
        const accept = c.req.header("accept");
        if (!accept?.trim()) {
            return await next();
        }
        const ok = accept.split(",").some((range) => {
            const [type, ...params] = range.split(";").map((s) => s.trim());
            const q = params.find((p) => p.startsWith("q="));
            return (
                produced.has(type?.toLowerCase() ?? "") &&
                (!q || Number(q.slice(2)) > 0)
            );
        });
        if (ok) {
            return await next();
        }
        return problemResponse(
            c,
            406,
            "not_acceptable",
            "This API answers in application/json or application/problem+json."
        );
    };
}

interface Schema {
    safeParse: (v: unknown) => {
        success: boolean;
        data?: unknown;
        error?: { issues: { path: PropertyKey[]; message: string }[] };
    };
}

/**
 * Parses each JSON response with its route's documented schema, so what goes
 * out matches the spec: unknown keys are stripped. A response that does not
 * parse is a bug: outside production it becomes a 500 so tests catch it; in
 * production it is recorded on the wide event and sent as is.
 */
export function validateResponses(
    api: OpenAPIHono<Env>,
    prefix: string,
    strict: boolean
): MiddlewareHandler {
    let schemas: Map<string, Schema> | undefined;
    return async (c, next) => {
        await next();
        schemas ??= new Map(
            api.openAPIRegistry.definitions.flatMap((d) => {
                if (d.type !== "route") {
                    return [];
                }
                const key = `${d.route.method.toUpperCase()} ${prefix}${d.route.path.replace(/\{(?<name>\w+)\}/gu, ":$<name>")}`;
                return Object.entries(d.route.responses).flatMap(
                    ([status, r]) => {
                        const schema = (
                            r as {
                                content?: Record<string, { schema?: unknown }>;
                            }
                        ).content?.["application/json"]?.schema;
                        return schema &&
                            typeof schema === "object" &&
                            "safeParse" in schema
                            ? [[`${key} ${status}`, schema as Schema] as const]
                            : [];
                    }
                );
            })
        );
        if (
            !c.res.headers.get("content-type")?.startsWith("application/json")
        ) {
            return;
        }
        const route = matchedRoutes(c)
            .filter((r) => r.method !== "ALL")
            .at(-1);
        const schema =
            route &&
            schemas.get(`${c.req.method} ${route.path} ${c.res.status}`);
        if (!schema) {
            return;
        }
        const parsed = schema.safeParse(await c.res.clone().json());
        if (parsed.success) {
            const headers = new Headers(c.res.headers);
            headers.delete("content-length");
            c.res = new Response(JSON.stringify(parsed.data), {
                status: c.res.status,
                headers,
            });
            return;
        }
        const issues = (parsed.error?.issues ?? [])
            .map((i) => `${i.path.join(".")}: ${i.message}`)
            .join("; ");
        event.exception(new Error(`response does not match spec: ${issues}`));
        if (!strict) {
            return;
        }
        c.res = problemResponse(c, 500, "response_invalid", issues);
    };
}
