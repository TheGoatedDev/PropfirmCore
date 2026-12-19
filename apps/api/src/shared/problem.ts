import { z } from "@hono/zod-openapi";
import { event } from "@propfirmcore/telemetry";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";

/** RFC 9457 problem details. Clients branch on `code`. */
export const problemSchema = z
    .object({
        type: z.url().openapi({
            example: "https://api.example.com/problems/not-found",
            description:
                "A page that explains this code: <PROBLEM_BASE_URL>/problems/<code with dashes>.",
        }),
        title: z.string(),
        status: z.number().int(),
        detail: z.string().optional(),
        instance: z.string().describe("The request id."),
        code: z
            .string()
            .describe("Machine-readable error. Branch on this.")
            .openapi({ example: "not_found" }),
        errors: z
            .array(z.object({ path: z.string(), message: z.string() }))
            .optional()
            .describe("Validation failures, on 422 only."),
    })
    .openapi("Problem");

export type ProblemBody = z.infer<typeof problemSchema>;

const titles: Record<number, string> = {
    400: "Bad Request",
    401: "Unauthorized",
    403: "Forbidden",
    404: "Not Found",
    405: "Method Not Allowed",
    406: "Not Acceptable",
    409: "Conflict",
    412: "Precondition Failed",
    415: "Unsupported Media Type",
    422: "Unprocessable Content",
    428: "Precondition Required",
    429: "Too Many Requests",
    500: "Internal Server Error",
    502: "Bad Gateway",
    503: "Service Unavailable",
    504: "Gateway Timeout",
};

const codes: Record<number, string> = {
    400: "bad_request",
    401: "unauthorized",
    403: "forbidden",
    404: "not_found",
    405: "method_not_allowed",
    406: "not_acceptable",
    409: "conflict",
    412: "precondition_failed",
    415: "unsupported_media_type",
    422: "validation_failed",
    428: "precondition_required",
    429: "rate_limited",
    500: "internal_error",
    502: "bad_gateway",
    503: "unavailable",
    504: "timeout",
};

export class Problem extends Error {
    readonly status: ContentfulStatusCode;
    readonly code: string;
    readonly detail?: string;
    readonly errors?: { path: string; message: string }[];

    constructor(
        status: ContentfulStatusCode,
        code: string = codes[status] ?? "error",
        detail?: string,
        errors?: { path: string; message: string }[]
    ) {
        super(detail ?? code);
        this.status = status;
        this.code = code;
        this.detail = detail;
        this.errors = errors;
    }
}

const trailingSlash = /\/$/u;

/** Dereferenceable problem type: broker bridges are third-party consumers. */
export function problemType(base: string, code: string): string {
    return `${base.replace(trailingSlash, "")}/problems/${code.replaceAll("_", "-")}`;
}

/** Set per request from the container; a default keeps tests and probes working. */
function problemBaseOf(c: Context): string {
    try {
        return c.var.scope?.cradle.problemBaseUrl ?? defaultProblemBase;
    } catch {
        return defaultProblemBase;
    }
}
export const defaultProblemBase = "http://localhost:3000";

export function problemBody(
    c: Context,
    status: number,
    code: string,
    detail?: string,
    errors?: ProblemBody["errors"]
): ProblemBody {
    return {
        type: problemType(problemBaseOf(c), code),
        title: titles[status] ?? "Error",
        status,
        ...(detail ? { detail } : {}),
        instance: c.get("requestId") ?? "",
        code,
        ...(errors ? { errors } : {}),
    };
}

export function problemResponse(
    c: Context,
    status: ContentfulStatusCode,
    code: string,
    detail?: string,
    errors?: ProblemBody["errors"]
): Response {
    event.set({ "app.error.code": code });
    return c.body(
        JSON.stringify(problemBody(c, status, code, detail, errors)),
        status,
        { "Content-Type": "application/problem+json" }
    );
}

export function onError(err: Error, c: Context): Response {
    if (err instanceof Problem) {
        return problemResponse(c, err.status, err.code, err.detail, err.errors);
    }
    if (err instanceof HTTPException) {
        const status = err.status as ContentfulStatusCode;
        return problemResponse(
            c,
            status,
            codes[status] ?? "error",
            err.message
        );
    }
    // @hono/otel records `err` (c.error) on the server span as a 5xx.
    return problemResponse(c, 500, "internal_error");
}

export function notFound(c: Context): Response {
    return problemResponse(
        c,
        404,
        "not_found",
        `No route for ${c.req.method} ${c.req.path}.`
    );
}

/** `@hono/zod-openapi` defaultHook: validation failures are 422 problems. */
export function defaultHook(
    result: { success: boolean; error?: unknown },
    c: Context
): Response | undefined {
    if (result.success) {
        return undefined;
    }
    const issues =
        (
            result.error as
                | {
                      issues?: { path: PropertyKey[]; message: string }[];
                  }
                | undefined
        )?.issues ?? [];
    return problemResponse(
        c,
        422,
        "validation_failed",
        "The request did not pass validation.",
        issues.map((i) => ({
            path: i.path.map(String).join("."),
            message: i.message,
        }))
    );
}

/** Every status title, for the problem pages. */
export const problemTitles = titles;

/** OpenAPI response entry for an error status. */
export function problem(description: string) {
    return {
        description,
        content: { "application/problem+json": { schema: problemSchema } },
    };
}
