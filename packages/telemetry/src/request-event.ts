import { isSpanContextValid, trace } from "@opentelemetry/api";
import { event, withRoot } from "./event.ts";

/**
 * Web server (Start) request middleware body: makes the instrumentation-http
 * server span the wide event, like the API's `wideEvent`.
 */
export async function requestEvent<T extends { response: Response }>(
    next: () => T | Promise<T>
): Promise<T> {
    const root = trace.getActiveSpan();
    const sc = root?.spanContext();
    if (!(root && sc && isSpanContextValid(sc))) {
        return await next();
    }
    return withRoot(root, async () => {
        event.set({ "app.request.id": sc.traceId });
        const result = await next();
        const { status, headers } = result.response;
        const location = headers.get("location");
        event.set({
            ...(status >= 300 && status < 400 && location
                ? {
                      "app.guard.redirect": new URL(location, "http://x")
                          .pathname,
                  }
                : {}),
            ...(status >= 400 && status < 500
                ? { "error.type": String(status) }
                : {}),
        });
        return result;
    });
}
