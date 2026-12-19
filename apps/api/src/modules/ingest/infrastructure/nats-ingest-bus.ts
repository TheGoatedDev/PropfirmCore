import type { JsMsg } from "@nats-io/jetstream";
import { AckPolicy, jetstream, jetstreamManager } from "@nats-io/jetstream";
import type { MsgHdrs } from "@nats-io/transport-node";
import { connect, headers } from "@nats-io/transport-node";
import {
    event,
    injectLink,
    linkFrom,
    withEvent,
} from "@propfirmcore/telemetry";
import type { AppContainer } from "@/container.ts";
import type { IngestPublish } from "@/modules/ingest/domain/ingest-bus.ts";
import {
    decodeFills,
    decodeSnapshot,
    encodeMsg,
    ingestConsumer,
    ingestFillsSubject,
    ingestSnapshotSubject,
    ingestStream,
} from "@/modules/ingest/domain/ingest-bus.ts";
import { log } from "@/shared/logger.ts";

type Nc = Awaited<ReturnType<typeof connect>>;

const alreadyExists = /already (?:in use|exists)/iu;

async function ignoreExists(p: Promise<unknown>) {
    try {
        await p;
    } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (!alreadyExists.test(msg)) {
            throw e;
        }
    }
}

export async function connectIngest(url: string, token: string): Promise<Nc> {
    const nc = await connect({ servers: url, token });
    const jsm = await jetstreamManager(nc);
    await ignoreExists(
        jsm.streams.add({
            name: ingestStream,
            subjects: [ingestSnapshotSubject, ingestFillsSubject],
        })
    );
    await ignoreExists(
        jsm.consumers.add(ingestStream, {
            durable_name: ingestConsumer,
            ack_policy: AckPolicy.Explicit,
        })
    );
    return nc;
}

/** Trace context and request id travel in headers, so a run links back. */
function linkHeaders(): MsgHdrs {
    const h = headers();
    for (const [k, v] of Object.entries(injectLink())) {
        h.set(k, v);
    }
    return h;
}

function carrierOf(h: MsgHdrs | undefined): Record<string, string> {
    return Object.fromEntries(h?.keys().map((k) => [k, h.get(k)]) ?? []);
}

export function natsPublish(nc: Nc): IngestPublish {
    const js = jetstream(nc);
    return {
        snapshot: async (msg) => {
            await js.publish(ingestSnapshotSubject, encodeMsg(msg), {
                headers: linkHeaders(),
            });
        },
        fills: async (msg) => {
            await js.publish(ingestFillsSubject, encodeMsg(msg), {
                headers: linkHeaders(),
            });
        },
    };
}

/** A settle run should finish within this of the first enqueue (docs/slo.md). */
const settleDeadlineMs = 60_000;

/** One container scope per message, so it sees one Firm config. */
export async function runIngestWorker(
    nc: Nc,
    container: AppContainer
): Promise<{ stop: () => Promise<void> }> {
    const js = jetstream(nc);
    const consumer = await js.consumers.get(ingestStream, ingestConsumer);
    const messages = await consumer.consume();
    log.info("worker ready");
    let stopping = false;
    const done = consume(messages, container, () => stopping);
    return {
        stop: async () => {
            stopping = true;
            messages.stop();
            await done;
        },
    };
}

async function consume(
    messages: AsyncIterable<JsMsg>,
    container: AppContainer,
    stopping: () => boolean
): Promise<void> {
    for await (const m of messages) {
        // Buffered but not started: leave it unacked for redelivery.
        if (stopping()) {
            break;
        }
        await settleMessage(m, container);
    }
}

/** The fields of a JetStream message one settle run reads. */
export type SettleMsg = Pick<
    JsMsg,
    "subject" | "data" | "headers" | "info" | "ack" | "nak"
>;

async function settleBySubject(
    settle: AppContainer["cradle"]["settle"],
    m: SettleMsg
) {
    if (m.subject === ingestSnapshotSubject) {
        return await settle.snapshot(decodeSnapshot(m.data));
    }
    if (m.subject === ingestFillsSubject) {
        return await settle.fills(decodeFills(m.data));
    }
}

/** One settle run: one wide event, acked on success, nak'd on a throw. */
export async function settleMessage(
    m: SettleMsg,
    container: AppContainer
): Promise<void> {
    const { links, fields } = linkFrom(carrierOf(m.headers));
    const ageMs = Math.max(
        0,
        Date.now() - Math.floor(m.info.timestampNanos / 1e6)
    );
    // One wide event per run; each redelivery is a new run.
    await withEvent(
        `job ${m.subject}`,
        {
            ...fields,
            "app.job.name": m.subject,
            "app.job.id": String(m.info.streamSequence),
            "app.job.attempt": m.info.deliveryCount,
            "app.job.age_ms": ageMs,
            ...(m.info.deliveryCount === 1
                ? { "app.job.queue_delay_ms": ageMs }
                : {}),
            "app.job.deadline_ms": settleDeadlineMs,
            "app.ingest.kind":
                m.subject === ingestFillsSubject ? "fills" : "snapshot",
        },
        async () => {
            try {
                const { settle } = container.createScope().cradle;
                const result = await settleBySubject(settle, m);
                // Expected failures are acked, not retried, as before.
                if (result?.isErr()) {
                    event.set({ "app.error.code": result.error });
                }
                event.set({ "app.job.will_retry": false });
                m.ack();
            } catch (e) {
                event.set({ "app.job.will_retry": true });
                m.nak();
                throw e;
            }
        },
        links
    ).catch(() => undefined); // recorded on the event; keep consuming
}
