import { context, SpanKind, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import {
    InMemorySpanExporter,
    SimpleSpanProcessor,
    TracerProvider,
} from "@opentelemetry/sdk-trace";
import { afterAll, beforeAll, beforeEach, expect, it as test } from "vitest";
import { event } from "./event.ts";
import { requestEvent } from "./request-event.ts";

const spans = new InMemorySpanExporter();
const provider = new TracerProvider({
    spanProcessors: [new SimpleSpanProcessor({ exporter: spans })],
});
const tracer = () => trace.getTracer("test");

beforeAll(() => {
    context.setGlobalContextManager(
        new AsyncLocalStorageContextManager().enable()
    );
    trace.setGlobalTracerProvider(provider);
});
afterAll(() => {
    trace.disable();
    context.disable();
});
beforeEach(() => spans.reset());

/** Stand-in for instrumentation-http: a server span around the handler. */
async function serve(response: Response, inside = () => {}) {
    await tracer().startActiveSpan(
        "GET",
        { kind: SpanKind.SERVER },
        async (span) => {
            await requestEvent(async () => {
                // A nested step, as beforeLoad or a server fn would be.
                await tracer().startActiveSpan("child", async (c) => {
                    inside();
                    c.end();
                });
                return { response };
            });
            span.end();
        }
    );
    await provider.forceFlush();
    return spans.getFinishedSpans().find((s) => s.name === "GET");
}

test("makes the server span the wide event", async () => {
    const root = await serve(new Response("ok"), () =>
        event.set({ "user.id": "u1" })
    );
    expect(root?.attributes).toMatchObject({
        "user.id": "u1",
        "app.request.id": root?.spanContext().traceId,
    });
    expect(root?.attributes["error.type"]).toBeUndefined();
});

test("records the guard redirect target", async () => {
    const root = await serve(
        new Response(null, {
            status: 307,
            headers: { location: "http://localhost/admin/signin" },
        })
    );
    expect(root?.attributes["app.guard.redirect"]).toBe("/admin/signin");
});

test("marks a 4xx with error.type", async () => {
    const root = await serve(new Response(null, { status: 404 }));
    expect(root?.attributes["error.type"]).toBe("404");
});

test("passes through without a server span", async () => {
    const out = await requestEvent(async () => ({ response: new Response() }));
    expect(out.response.status).toBe(200);
});
