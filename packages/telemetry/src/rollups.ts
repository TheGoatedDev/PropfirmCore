import type { Context, Span } from "@opentelemetry/api";
import { SpanKind } from "@opentelemetry/api";
import type {
    ReadableSpan,
    Span as SdkSpan,
    SpanProcessor,
} from "@opentelemetry/sdk-trace";
import { rootSpan } from "./event.ts";

interface Counts {
    db: number;
    dbMs: number;
    http: number;
    httpMs: number;
}

const ms = ([s, ns]: [number, number]) => s * 1e3 + ns / 1e6;

/**
 * Writes DB and outbound HTTP rollups onto the wide event, so one query
 * answers "which requests ran 50 queries".
 */
export class RollupSpanProcessor implements SpanProcessor {
    private readonly rootOf = new Map<string, Span>();
    private readonly counts = new WeakMap<Span, Counts>();

    onStart(span: SdkSpan, parentContext: Context): void {
        const root = rootSpan(parentContext);
        if (root && root !== span) {
            this.rootOf.set(span.spanContext().spanId, root);
        }
    }

    onEnd(span: ReadableSpan): void {
        const id = span.spanContext().spanId;
        const root = this.rootOf.get(id);
        if (!root) {
            return;
        }
        this.rootOf.delete(id);
        const isDb = span.attributes["db.system.name"] !== undefined;
        const isHttp =
            span.kind === SpanKind.CLIENT &&
            span.attributes["http.request.method"] !== undefined;
        if (!(isDb || isHttp)) {
            return;
        }
        const c = this.counts.get(root) ?? {
            db: 0,
            dbMs: 0,
            http: 0,
            httpMs: 0,
        };
        this.counts.set(root, c);
        const d = ms(span.duration);
        if (isDb) {
            c.db += 1;
            c.dbMs += d;
            root.setAttributes({
                "app.db.query_count": c.db,
                "app.db.duration_ms": Math.round(c.dbMs),
            });
        } else {
            c.http += 1;
            c.httpMs += d;
            root.setAttributes({
                "app.http_client.call_count": c.http,
                "app.http_client.duration_ms": Math.round(c.httpMs),
            });
        }
    }

    // biome-ignore lint/style/useThisInClassMethods: SpanProcessor interface method; rollups buffer nothing to flush
    forceFlush(): Promise<void> {
        return Promise.resolve();
    }

    shutdown(): Promise<void> {
        this.rootOf.clear();
        return Promise.resolve();
    }
}
