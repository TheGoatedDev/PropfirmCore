import {
    context,
    propagation,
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
import type { Db } from "@propfirmcore/db";
import { asValue } from "awilix";
import { okAsync } from "neverthrow";
import {
    afterAll,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import { createAppContainer } from "@/container.ts";
import { defaultFirmPath, loadFirmFromPath } from "@/modules/firm/index.ts";
import type { Settle } from "@/modules/ingest/application/ingest.service.ts";
import {
    encodeMsg,
    ingestSnapshotSubject,
} from "@/modules/ingest/domain/ingest-bus.ts";
import type { SettleMsg } from "@/modules/ingest/infrastructure/nats-ingest-bus.ts";
import { settleMessage } from "@/modules/ingest/infrastructure/nats-ingest-bus.ts";

const spans = new InMemorySpanExporter();
const provider = new TracerProvider({
    spanProcessors: [new SimpleSpanProcessor({ exporter: spans })],
});
const firm = loadFirmFromPath(defaultFirmPath());
const publisher = {
    traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
    spanId: "00f067aa0ba902b7",
};

function message(): SettleMsg & { ack: () => void; nak: () => void } {
    const h = new Map([
        ["traceparent", `00-${publisher.traceId}-${publisher.spanId}-01`],
        ["x-request-id", "req-7"],
        ["x-user-id", "u1"],
    ]);
    return {
        subject: ingestSnapshotSubject,
        data: encodeMsg({
            accountId: "a1",
            externalId: "s1",
            equity: 50_000,
            balance: 50_000,
            ts: "2026-01-01T00:00:00Z",
            positions: [],
        }),
        headers: {
            keys: () => [...h.keys()],
            get: (k: string) => h.get(k) ?? "",
        } as unknown as SettleMsg["headers"],
        info: {
            streamSequence: 42,
            deliveryCount: 2,
            timestampNanos: (Date.now() - 1000) * 1e6,
        } as SettleMsg["info"],
        ack: vi.fn(),
        nak: vi.fn(),
    };
}

function containerWith(settle: Partial<Settle>) {
    return createAppContainer().register({
        db: asValue({} as Db),
        firmHolder: asValue({ current: firm }),
        settle: asValue(settle as Settle),
    });
}

async function root() {
    await provider.forceFlush();
    const all = spans.getFinishedSpans();
    // biome-ignore lint/suspicious/noMisplacedAssertion: test helper, only called inside test bodies
    expect(all).toHaveLength(1);
    return all[0];
}

describe("worker job event", () => {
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

    it("one root event per run, linked to the request that enqueued it", async () => {
        const m = message();
        await settleMessage(
            m,
            containerWith({ snapshot: () => okAsync({} as never) })
        );
        const span = await root();
        expect(span.name).toBe("job ingest.snapshot");
        expect(span.parentSpanContext).toBeUndefined();
        expect(span.attributes).toMatchObject({
            "app.job.name": "ingest.snapshot",
            "app.job.id": "42",
            "app.job.attempt": 2,
            "app.job.deadline_ms": 60_000,
            "app.job.will_retry": false,
            "app.request.id": "req-7",
            "user.id": "u1",
        });
        expect(span.attributes["app.job.age_ms"]).toBeGreaterThanOrEqual(1000);
        // A redelivery has no queue delay of its own.
        expect(span.attributes["app.job.queue_delay_ms"]).toBeUndefined();
        expect(span.links[0]?.context.traceId).toBe(publisher.traceId);
        expect(span.spanContext().traceId).not.toBe(publisher.traceId);
        expect(span.status.code).toBe(SpanStatusCode.UNSET);
        expect(m.ack).toHaveBeenCalled();
    });

    it("the first delivery carries its queue delay", async () => {
        const m = message();
        m.info = { ...m.info, deliveryCount: 1 };
        await settleMessage(
            m,
            containerWith({ snapshot: () => okAsync({} as never) })
        );
        const span = await root();
        expect(span.attributes["app.job.queue_delay_ms"]).toBe(
            span.attributes["app.job.age_ms"]
        );
    });

    it("a throw is ERROR with will_retry and a nak", async () => {
        const m = message();
        await settleMessage(
            m,
            containerWith({
                snapshot: () => {
                    throw new Error("db down");
                },
            })
        );
        const span = await root();
        expect(span.status.code).toBe(SpanStatusCode.ERROR);
        expect(span.attributes["app.job.will_retry"]).toBe(true);
        expect(span.attributes["error.type"]).toBe("Error");
        expect(span.events.map((e) => e.name)).toContain("exception");
        expect(m.nak).toHaveBeenCalled();
    });
});
