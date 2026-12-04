import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { log } from "./logger.ts";

/** RFC 9457 problem details. Clients branch on `code`. */
export const problemSchema = z
    .object({
        type: z.string().openapi({ example: "about:blank" }),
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
    409: "Conflict",
    415: "Unsupported Media Type",
    422: "Unprocessable Content",
    429: "Too Many Requests",
    500: "Internal Server Error",
    502: "Bad Gateway",
    503: "Service Unavailable",
};

const codes: Record<number, string> = {
    400: "bad_request",
    401: "unauthorized",
    403: "forbidden",
    404: "not_found",
    405: "method_not_allowed",
    409: "conflict",
    415: "unsupported_media_type",
    422: "validation_failed",
    429: "rate_limited",
    500: "internal_error",
    502: "bad_gateway",
    503: "unavailable",
};

export class Problem extends Error {
    constructor(
        readonly status: ContentfulStatusCode,
        readonly code: string = codes[status] ?? "error",
        readonly detail?: string,
        readonly errors?: { path: string; message: string }[],
    ) {
        super(detail ?? code);
    }
}

/** Service errors ("not pending", "kyc required") as problems. */
const serviceStatus: Record<string, ContentfulStatusCode> = {
    "not found": 404,
    notFound: 404,
    forbidden: 403,
    badRequest: 422,
    "kyc required": 403,
    "not pending": 409,
    "not approved": 409,
    "already paid": 409,
    "not funded": 409,
    "not active": 409,
    "not failed": 409,
    frozen: 409,
    uncoverable: 409,
    exists: 409,
    lastAdmin: 409,
    inUse: 409,
    "amount too high": 422,
    "unknown product": 422,
    "unknown broker": 422,
    "unknown provider": 422,
    "bridge failed": 502,
    "unknown bridge": 500,
};

export function serviceProblem(error: string, detail?: string): Problem {
    const code = error
        .replace(/([a-z])([A-Z])/g, "$1_$2")
        .replaceAll(" ", "_")
        .toLowerCase();
    return new Problem(serviceStatus[error] ?? 400, code, detail ?? error);
}

export function problemBody(
    c: Context,
    status: number,
    code: string,
    detail?: string,
    errors?: ProblemBody["errors"],
): ProblemBody {
    return {
        type: "about:blank",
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
    errors?: ProblemBody["errors"],
): Response {
    return c.body(
        JSON.stringify(problemBody(c, status, code, detail, errors)),
        status,
        { "Content-Type": "application/problem+json" },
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
            err.message,
        );
    }
    log.error({ err, requestId: c.get("requestId") }, "unhandled");
    return problemResponse(c, 500, "internal_error");
}

export function notFound(c: Context): Response {
    return problemResponse(
        c,
        404,
        "not_found",
        `No route for ${c.req.method} ${c.req.path}.`,
    );
}

/** `@hono/zod-openapi` defaultHook: validation failures are 422 problems. */
export function defaultHook(
    result: { success: boolean; error?: unknown },
    c: Context,
): Response | undefined {
    if (result.success) return undefined;
    const issues =
        (
            result.error as {
                issues?: { path: PropertyKey[]; message: string }[];
            }
        )?.issues ?? [];
    return problemResponse(
        c,
        422,
        "validation_failed",
        "The request did not pass validation.",
        issues.map((i) => ({
            path: i.path.map(String).join("."),
            message: i.message,
        })),
    );
}

/** OpenAPI response entry for an error status. */
export function problem(description: string) {
    return {
        description,
        content: { "application/problem+json": { schema: problemSchema } },
    };
}
