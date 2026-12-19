// The Start web servers' OTel setup. Each app bundles it with esbuild into
// .output/instrumentation.cjs and starts `node --require` it, because the
// runtime image holds only .output. Plain OTLP from OTEL_* env, like the API.
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-proto";
import { HttpInstrumentation } from "@opentelemetry/instrumentation-http";
import { UndiciInstrumentation } from "@opentelemetry/instrumentation-undici";
import { startNodeSdk } from "@opentelemetry/sdk-node";
import { BatchSpanProcessor } from "@opentelemetry/sdk-trace";
import { RollupSpanProcessor } from "./rollups.ts";

// Wide events need room: the SDK drops attributes after 128 by default.
process.env.OTEL_SPAN_ATTRIBUTE_COUNT_LIMIT ??= "512";
process.env.OTEL_ATTRIBUTE_VALUE_LENGTH_LIMIT ??= "2048";

const exporting = Boolean(
    process.env.OTEL_EXPORTER_OTLP_ENDPOINT ||
        process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT
);

// Built JS, CSS and the favicon: no event (Caddy can log them if needed).
const asset = /^(?:\/admin)?\/(?:assets\/|favicon|brand\/)/u;

const sdk = startNodeSdk({
    logLevel: process.env.OTEL_LOG_LEVEL ?? (exporting ? "warn" : "none"),
    spanProcessors: [
        new RollupSpanProcessor(),
        ...(exporting
            ? [new BatchSpanProcessor({ exporter: new OTLPTraceExporter() })]
            : []),
    ],
    metricReaders: [],
    logRecordProcessors: [],
    instrumentations: [
        // The server span is the wide event; outbound calls are fetch (undici).
        new HttpInstrumentation({
            ignoreIncomingRequestHook: (req) => asset.test(req.url ?? ""),
            ignoreOutgoingRequestHook: () => true,
        }),
        new UndiciInstrumentation(),
    ],
});

// Flush buffered spans on exit; Nitro owns SIGTERM and closes the server.
process.once("beforeExit", () => void sdk.shutdown().catch(() => undefined));
process.once("SIGTERM", () => void sdk.shutdown().catch(() => undefined));

// Nitro imports node:http as ESM, which the require hook never sees. Loading
// it here patches the shared Server.prototype.emit for both module systems.
require("node:http");
