import { SpanKind, SpanStatusCode, trace } from "@opentelemetry/api";
import { PostgresJsPreparedQuery } from "drizzle-orm/postgres-js";

const tracer = trace.getTracer("@propfirmcore/db");

// shortcut: no OTel instrumentation exists for postgres.js, so we wrap
// Drizzle's prepared query. Raw `sql` calls and Drizzle's untyped session
// paths are not traced; swap for an upstream instrumentation when one ships.
let patched = false;

/** One CLIENT span per Drizzle query: parametrized text only, never values. */
export function traceDrizzleQueries(): void {
    if (patched) return;
    patched = true;
    const proto = PostgresJsPreparedQuery.prototype as unknown as Record<
        "execute" | "all",
        (this: { queryString: string }, ...a: unknown[]) => Promise<unknown>
    >;
    for (const method of ["execute", "all"] as const) {
        const original = proto[method];
        proto[method] = function (this: { queryString: string }, ...args) {
            const op = this.queryString.trimStart().split(/\s/, 1)[0];
            const name = op ? op.toUpperCase() : "postgresql";
            return tracer.startActiveSpan(
                name,
                {
                    kind: SpanKind.CLIENT,
                    attributes: {
                        "db.system.name": "postgresql",
                        "db.operation.name": name,
                        "db.query.text": this.queryString,
                    },
                },
                async (span) => {
                    try {
                        return await original.apply(this, args);
                    } catch (err) {
                        span.recordException(err as Error);
                        span.setStatus({ code: SpanStatusCode.ERROR });
                        span.setAttribute(
                            "error.type",
                            (err as Error).constructor?.name ?? "Error",
                        );
                        throw err;
                    } finally {
                        span.end();
                    }
                },
            );
        };
    }
}
