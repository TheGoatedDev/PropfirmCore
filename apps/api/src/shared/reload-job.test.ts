import { context, SpanStatusCode, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import {
    InMemorySpanExporter,
    SimpleSpanProcessor,
    TracerProvider,
} from "@opentelemetry/sdk-trace";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { reloadJob } from "./reload-job.ts";

const spans = new InMemorySpanExporter();
const provider = new TracerProvider({
    spanProcessors: [new SimpleSpanProcessor({ exporter: spans })],
});

async function only() {
    await provider.forceFlush();
    const all = spans.getFinishedSpans();
    expect(all).toHaveLength(1);
    return all[0];
}

describe("reloadJob", () => {
    beforeAll(() => {
        context.setGlobalContextManager(
            new AsyncLocalStorageContextManager().enable(),
        );
        trace.setGlobalTracerProvider(provider);
    });
    afterAll(() => {
        trace.disable();
        context.disable();
    });
    beforeEach(() => spans.reset());

    it("one event per run with the job fields", async () => {
        await reloadJob("firm_reload", async () => undefined);
        const span = await only();
        expect(span.name).toBe("job firm_reload");
        expect(span.attributes).toMatchObject({
            "app.job.name": "firm_reload",
            "app.job.attempt": 1,
            "app.job.will_retry": false,
        });
        expect(span.attributes["app.job.id"]).toEqual(expect.any(String));
    });

    it("a failed run is ERROR and does not throw", async () => {
        await expect(
            reloadJob("roles_reload", async () => {
                throw new Error("db down");
            }),
        ).resolves.toBeUndefined();
        const span = await only();
        expect(span.status.code).toBe(SpanStatusCode.ERROR);
    });
});
