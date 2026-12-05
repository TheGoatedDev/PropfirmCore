import type { OpenAPIHono } from "@hono/zod-openapi";
import type { Context, Env, MiddlewareHandler } from "hono";
import { matchedRoutes } from "hono/route";
import { notFound, problemResponse } from "./problem.ts";

type RouteInfo = { method: string; path: string };

const toRegExp = (path: string) =>
    new RegExp(
        `^${path
            .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
            .replace(/:\w+/g, "[^/]+")
            .replace(/\*/g, ".*")}$`,
    );

/** Methods some handler answers on `path`; middleware (ALL) does not count. */
export function allowedMethods(routes: RouteInfo[], path: string): string[] {
    const methods = new Set<string>();
    for (const r of routes) {
        if (r.method !== "ALL" && toRegExp(r.path).test(path)) {
            methods.add(r.method);
        }
    }
    if (methods.size === 0) return [];
    // Hono answers HEAD for GET routes; the CORS middleware answers OPTIONS.
    if (methods.has("GET")) methods.add("HEAD");
    methods.add("OPTIONS");
    return [...methods];
}

/** notFound handler: 405 with Allow when the path exists under another method. */
export function notFoundOrMethodNotAllowed(app: {
    routes: RouteInfo[];
}): (c: Context) => Response {
    return (c) => {
        const allow = allowedMethods(app.routes, c.req.path);
        if (allow.length === 0) return notFound(c);
        c.header("Allow", allow.join(", "));
        return problemResponse(
            c,
            405,
            "method_not_allowed",
            `${c.req.method} is not allowed on ${c.req.path}.`,
        );
    };
}

/** 415 when a body is sent to a route in a media type its spec does not declare. */
export function requireDeclaredMediaType(
    api: OpenAPIHono<Env>,
    prefix: string,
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
                              `${d.route.method.toUpperCase()} ${prefix}${d.route.path.replace(/\{(\w+)\}/g, ":$1")}`,
                              Object.keys(content),
                          ] as const,
                      ]
                    : [];
            }),
        );
        const route = matchedRoutes(c)
            .filter((r) => r.method !== "ALL")
            .at(-1);
        const types = route && accepts.get(`${c.req.method} ${route.path}`);
        if (!types) return next();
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
                `Send the body as ${types.join(" or ")}.`,
            );
        }
        return next();
    };
}

const produced = new Set([
    "*/*",
    "application/*",
    "application/json",
    "application/problem+json",
]);

/** 406 when Accept names none of the JSON types every /v1 route answers in. */
export function requireAcceptableJson(): MiddlewareHandler {
    return async (c, next) => {
        const accept = c.req.header("accept");
        if (!accept?.trim()) return next();
        const ok = accept.split(",").some((range) => {
            const [type, ...params] = range.split(";").map((s) => s.trim());
            const q = params.find((p) => p.startsWith("q="));
            return (
                produced.has(type?.toLowerCase() ?? "") &&
                (!q || Number(q.slice(2)) > 0)
            );
        });
        if (ok) return next();
        return problemResponse(
            c,
            406,
            "not_acceptable",
            "This API answers in application/json or application/problem+json.",
        );
    };
}
