// Loaded with `--import` before main.ts / worker.ts. Plain OTLP, configured
// only by OTEL_* env (OTEL_EXPORTER_OTLP_ENDPOINT, OTEL_SERVICE_NAME,
// OTEL_RESOURCE_ATTRIBUTES=service.version=<sha>,deployment.environment.name=<env>).
import { register } from "node:module";
import { getNodeAutoInstrumentations } from "@opentelemetry/auto-instrumentations-node";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-proto";
import { startNodeSdk } from "@opentelemetry/sdk-node";
import { BatchSpanProcessor } from "@opentelemetry/sdk-trace";
import { drainAll, RollupSpanProcessor } from "@propfirmcore/telemetry";

// ESM imports (pino) only get patched through this loader hook. It cannot
// parse JSX (packages/emails templates), and nothing there needs patching.
register("@opentelemetry/instrumentation/hook.mjs", import.meta.url, {
    data: { exclude: [/\.tsx$/u] },
});

// Wide events need room: the SDK drops attributes after 128 by default.
process.env.OTEL_SPAN_ATTRIBUTE_COUNT_LIMIT ??= "512";
process.env.OTEL_ATTRIBUTE_VALUE_LENGTH_LIMIT ??= "2048";

// No collector configured (dev, tests): keep spans in-process for request
// ids and rollups, but export nothing and stay quiet.
const exporting = Boolean(
    process.env.OTEL_EXPORTER_OTLP_ENDPOINT ??
        process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT
);

const sdk = startNodeSdk({
    logLevel: process.env.OTEL_LOG_LEVEL ?? (exporting ? "warn" : "none"),
    spanProcessors: [
        new RollupSpanProcessor(),
        ...(exporting
            ? [new BatchSpanProcessor({ exporter: new OTLPTraceExporter() })]
            : []),
    ],
    ...(exporting ? {} : { metricReaders: [], logRecordProcessors: [] }),
    instrumentations: [
        getNodeAutoInstrumentations({
            // @hono/otel owns the server span: one per request.
            "@opentelemetry/instrumentation-http": {
                disableIncomingRequestInstrumentation: true,
            },
            // Child spans only for DB and outbound HTTP.
            "@opentelemetry/instrumentation-dns": { enabled: false },
            "@opentelemetry/instrumentation-net": { enabled: false },
            "@opentelemetry/instrumentation-fs": { enabled: false },
        }),
    ],
});

async function shutdown() {
    await sdk.shutdown().catch(() => undefined);
}
// Flush buffered spans before the process exits.
process.once("beforeExit", shutdown);
// Stop the HTTP server / NATS consumer and let in-flight work end first.
process.once("SIGTERM", async () => {
    await drainAll();
    await shutdown();
    process.exit(143);
});
