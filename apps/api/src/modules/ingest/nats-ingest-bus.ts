import { AckPolicy, jetstream, jetstreamManager } from "@nats-io/jetstream";
import { connect } from "@nats-io/transport-node";
import type { AppContainer } from "@/container.ts";
import { log } from "@/shared/logger.ts";
import {
    decodeFills,
    decodeSnapshot,
    encodeMsg,
    type IngestPublish,
    ingestConsumer,
    ingestFillsSubject,
    ingestSnapshotSubject,
    ingestStream,
} from "./ingest-bus.ts";

type Nc = Awaited<ReturnType<typeof connect>>;

async function ignoreExists(p: Promise<unknown>) {
    try {
        await p;
    } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (!/already (in use|exists)/i.test(msg)) throw e;
    }
}

export async function connectIngest(url: string, token: string): Promise<Nc> {
    const nc = await connect({ servers: url, token });
    const jsm = await jetstreamManager(nc);
    await ignoreExists(
        jsm.streams.add({
            name: ingestStream,
            subjects: [ingestSnapshotSubject, ingestFillsSubject],
        }),
    );
    await ignoreExists(
        jsm.consumers.add(ingestStream, {
            durable_name: ingestConsumer,
            ack_policy: AckPolicy.Explicit,
        }),
    );
    return nc;
}

export function natsPublish(nc: Nc): IngestPublish {
    const js = jetstream(nc);
    return {
        snapshot: async (msg) => {
            await js.publish(ingestSnapshotSubject, encodeMsg(msg));
        },
        fills: async (msg) => {
            await js.publish(ingestFillsSubject, encodeMsg(msg));
        },
    };
}

/** One container scope per message, so it sees one Firm config. */
export async function runIngestWorker(
    nc: Nc,
    container: AppContainer,
): Promise<void> {
    const js = jetstream(nc);
    const consumer = await js.consumers.get(ingestStream, ingestConsumer);
    const messages = await consumer.consume();
    log.info("worker ready");
    for await (const m of messages) {
        try {
            const { settle } = container.createScope().cradle;
            if (m.subject === ingestSnapshotSubject) {
                await settle.snapshot(decodeSnapshot(m.data));
            } else if (m.subject === ingestFillsSubject) {
                await settle.fills(decodeFills(m.data));
            }
            m.ack();
        } catch (e) {
            log.error({ err: e });
            m.nak();
        }
    }
}
