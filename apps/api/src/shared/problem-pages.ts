import type { Context } from "hono";
import { html } from "hono/html";
import { describeError } from "./errors.ts";
import { problemTitles } from "./problem.ts";

// Codes the HTTP layer sets itself (problem.ts, middleware), by wire code.
const httpCodes: Record<string, { status: number; detail: string }> = {
    unauthorized: { status: 401, detail: "Sign in, or send a valid API key." },
    forbidden: { status: 403, detail: "You may see this, but not do this." },
    not_found: {
        status: 404,
        detail: "Nothing exists here, or you may not see it.",
    },
    method_not_allowed: { status: 405, detail: "See the Allow header." },
    not_acceptable: {
        status: 406,
        detail: "Accept application/json or application/problem+json.",
    },
    unsupported_media_type: {
        status: 415,
        detail: "Send the body as the route's documented media type.",
    },
    precondition_failed: {
        status: 412,
        detail: "Someone changed this since your GET. GET it again, then retry with its ETag.",
    },
    precondition_required: {
        status: 428,
        detail: "Send If-Match with the ETag from your last GET.",
    },
    validation_failed: {
        status: 422,
        detail: "The request failed validation. errors[] lists each field.",
    },
    invalid_cursor: {
        status: 422,
        detail: "Send a cursor exactly as a previous page returned it.",
    },
    currency_mismatch: {
        status: 422,
        detail: "Send money in the firm's currency, as integer minor units.",
    },
    rate_limited: { status: 429, detail: "Wait for Retry-After seconds." },
    internal_error: {
        status: 500,
        detail: "Our fault. Report the instance (request id).",
    },
    response_invalid: {
        status: 500,
        detail: "The server built a response its own spec does not allow. Report the instance.",
    },
    not_ready: { status: 503, detail: "A dependency is down. Retry later." },
};

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

/** GET /problems/:code: the page a problem `type` URI points at. */
export function problemPage(c: Context): Response {
    const slug = c.req.param("code") ?? "";
    if (!slugPattern.test(slug)) {
        return c.notFound() as Response;
    }
    const code = slug.replaceAll("-", "_");
    const known = httpCodes[code] ?? describeError(code);
    const title = known ? (problemTitles[known.status] ?? "Error") : "Error";
    return c.html(
        html`<!doctype html>
            <html lang="en">
                <head>
                    <meta charset="utf-8" />
                    <title>${code}</title>
                </head>
                <body>
                    <h1><code>${code}</code></h1>
                    <p>${known ? `${known.status} ${title}` : "An error code from this API."}</p>
                    <p>${known?.detail ?? "Branch on code; detail says what went wrong."}</p>
                    <p>API reference: <a href="/docs">/docs</a></p>
                </body>
            </html>`
    ) as Response;
}
