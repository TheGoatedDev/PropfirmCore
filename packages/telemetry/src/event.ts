import type { Context, Link, Span } from "@opentelemetry/api";
import {
    context,
    createContextKey,
    isSpanContextValid,
    propagation,
    ROOT_CONTEXT,
    SpanKind,
    SpanStatusCode,
    trace,
} from "@opentelemetry/api";
import type { EventFields } from "./fields.ts";

const ROOT = createContextKey("app.root_span");
const tracer = trace.getTracer("@propfirmcore/telemetry");

// Fields a job copies from the request that enqueued it.
const carried = new WeakMap<Span, { requestId?: string; userId?: string }>();

/** The root span of the current unit of work, if any. */
export function rootSpan(ctx: Context = context.active()): Span | undefined {
    return ctx.getValue(ROOT) as Span | undefined;
}

export const event = {
    /** Add fields to the wide event (the root span), from any depth. */
    set(fields: Partial<EventFields>): void {
        const root = rootSpan();
        if (!root) {
            return;
        }
        for (const [k, v] of Object.entries(fields)) {
            if (v !== undefined && v !== "") {
                root.setAttribute(k, v);
            }
        }
        const requestId = fields["app.request.id"];
        const userId = fields["user.id"];
        if (requestId || userId) {
            carried.set(root, {
                ...carried.get(root),
                ...(requestId ? { requestId } : {}),
                ...(userId ? { userId } : {}),
            });
        }
    },
    /** Record a caught error on the wide event without failing it. */
    exception(err: unknown): void {
        rootSpan()?.recordException(err instanceof Error ? err : String(err));
    },
};

/** Run `fn` with `span` as the root that `event.set()` writes to. */
export function withRoot<T>(span: Span, fn: () => T): T {
    return context.with(context.active().setValue(ROOT, span), fn);
}

function fail(span: Span, err: unknown): void {
    span.recordException(err instanceof Error ? err : String(err));
    span.setStatus({ code: SpanStatusCode.ERROR });
    span.setAttribute(
        "error.type",
        err instanceof Error ? err.constructor.name : "Error"
    );
}

/**
 * One wide event for a unit of work that no instrumentation starts a span
 * for: a job run, cron run or webhook delivery. Starts a new trace.
 */
export function withEvent<T>(
    name: string,
    fields: Partial<EventFields>,
    fn: (span: Span) => Promise<T>,
    links: Link[] = []
): Promise<T> {
    return tracer.startActiveSpan(
        name,
        { root: true, links, kind: SpanKind.CONSUMER },
        (span) =>
            withRoot(span, async () => {
                event.set(fields);
                try {
                    return await fn(span);
                } catch (err) {
                    fail(span, err);
                    throw err;
                } finally {
                    span.end();
                }
            })
    );
}

/** A child span for a business step whose own duration matters. */
export function businessSpan<T>(
    name: string,
    fn: () => Promise<T>
): Promise<T> {
    return tracer.startActiveSpan(name, async (span) => {
        try {
            return await fn();
        } catch (err) {
            fail(span, err);
            throw err;
        } finally {
            span.end();
        }
    });
}

/** Trace context plus request id and user id, for an async payload. */
export function injectLink(carrier: Record<string, string> = {}) {
    propagation.inject(context.active(), carrier);
    const root = rootSpan();
    const c = root ? carried.get(root) : undefined;
    if (c?.requestId) {
        carrier["x-request-id"] = c.requestId;
    }
    if (c?.userId) {
        carrier["x-user-id"] = c.userId;
    }
    return carrier;
}

/** The span link and copied fields for a job run, from `injectLink`. */
export function linkFrom(carrier: Record<string, string>): {
    links: Link[];
    fields: Partial<EventFields>;
} {
    const sc = trace.getSpanContext(propagation.extract(ROOT_CONTEXT, carrier));
    return {
        links: sc && isSpanContextValid(sc) ? [{ context: sc }] : [],
        fields: {
            "app.request.id": carrier["x-request-id"],
            "user.id": carrier["x-user-id"],
        },
    };
}
