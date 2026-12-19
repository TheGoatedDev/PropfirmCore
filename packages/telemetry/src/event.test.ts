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
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
    businessSpan,
    event,
    injectLink,
    linkFrom,
    withEvent,
} from "./event.ts";
import { RollupSpanProcessor } from "./rollups.ts";

const spans = new InMemorySpanExporter();
const provider = new TracerProvider({
    spanProcessors: [
        new RollupSpanProcessor(),
        new SimpleSpanProcessor({ exporter: spans }),
    ],
});
// SimpleSpanProcessor exports asynchronously; flush before reading.
let finished: ReturnType<typeof spans.getFinishedSpans> = [];
const flush = async () => {
    await provider.forceFlush();
    finished = spans.getFinishedSpans();
};
const named = (name: string) => finished.find((s) => s.name === name);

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

describe("wide event", () => {
    it("event.set inside a child span writes to the root", async () => {
        await withEvent("job settle", { "app.job.name": "settle" }, () =>
            businessSpan("settle", () => {
                event.set({ "app.trading_account.id": "a1" });
                return Promise.resolve();
            })
        );
        await flush();
        expect(named("job settle")?.attributes).toMatchObject({
            "app.job.name": "settle",
            "app.trading_account.id": "a1",
        });
        expect(named("settle")?.attributes["app.trading_account.id"]).toBe(
            undefined
        );
    });

    it("drops unknown values instead of writing empty fields", async () => {
        await withEvent("job x", {}, () => {
            event.set({ "user.id": undefined, "app.client.version": "" });
            return Promise.resolve();
        });
        await flush();
        expect(named("job x")?.attributes).toEqual({});
    });

    it("a thrown error fails the event", async () => {
        await expect(
            withEvent("job boom", {}, () =>
                Promise.reject(new RangeError("boom"))
            )
        ).rejects.toThrow("boom");
        await flush();
        const root = named("job boom");
        expect(root?.status.code).toBe(SpanStatusCode.ERROR);
        expect(root?.attributes["error.type"]).toBe("RangeError");
        expect(root?.events.map((e) => e.name)).toContain("exception");
    });

    it("rolls up DB and outbound HTTP child spans", async () => {
        const tracer = trace.getTracer("test");
        await withEvent("job r", {}, () => {
            for (let i = 0; i < 2; i += 1) {
                tracer
                    .startSpan("SELECT", {
                        kind: SpanKind.CLIENT,
                        attributes: { "db.system.name": "postgresql" },
                    })
                    .end();
            }
            tracer
                .startSpan("GET", {
                    kind: SpanKind.CLIENT,
                    attributes: { "http.request.method": "GET" },
                })
                .end();
            return Promise.resolve();
        });
        await flush();
        expect(named("job r")?.attributes).toMatchObject({
            "app.db.query_count": 2,
            "app.http_client.call_count": 1,
        });
    });

    it("links a job run to the request that enqueued it", async () => {
        let carrier: Record<string, string> = {};
        await withEvent("request", {}, () => {
            event.set({ "app.request.id": "req-1", "user.id": "u1" });
            carrier = injectLink();
            return Promise.resolve();
        });
        const { links, fields } = linkFrom(carrier);
        await withEvent("job linked", fields, async () => undefined, links);
        await flush();
        const job = named("job linked");
        expect(job?.attributes).toMatchObject({
            "app.request.id": "req-1",
            "user.id": "u1",
        });
        expect(job?.links[0]?.context.traceId).toBe(
            named("request")?.spanContext().traceId
        );
        expect(job?.spanContext().traceId).not.toBe(
            named("request")?.spanContext().traceId
        );
    });
});
