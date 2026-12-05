import { SpanKind, trace } from "@opentelemetry/api";
import {
    InMemorySpanExporter,
    SimpleSpanProcessor,
    TracerProvider,
} from "@opentelemetry/sdk-trace";
import { NoopCache } from "drizzle-orm/cache/core";
import { NoopLogger } from "drizzle-orm/logger";
import { PostgresJsPreparedQuery } from "drizzle-orm/postgres-js";
import { afterAll, expect, it } from "vitest";
import { traceDrizzleQueries } from "./tracing.ts";

const spans = new InMemorySpanExporter();
const provider = new TracerProvider({
    spanProcessors: [new SimpleSpanProcessor({ exporter: spans })],
});
trace.setGlobalTracerProvider(provider);
afterAll(() => trace.disable());

it("wraps each Drizzle query in a client span without parameter values", async () => {
    traceDrizzleQueries();
    const client = { unsafe: async () => [{ n: 1 }] };
    const q = new PostgresJsPreparedQuery(
        client as never,
        "select $1 as n",
        ["secret-param"],
        new NoopLogger(),
        new NoopCache(),
        undefined,
        undefined,
        undefined,
        false,
    );
    expect(await q.execute()).toEqual([{ n: 1 }]);
    await provider.forceFlush();
    const [span] = spans.getFinishedSpans();
    expect(span.name).toBe("SELECT");
    expect(span.kind).toBe(SpanKind.CLIENT);
    expect(span.attributes).toEqual({
        "db.system.name": "postgresql",
        "db.operation.name": "SELECT",
        "db.query.text": "select $1 as n",
    });
});
