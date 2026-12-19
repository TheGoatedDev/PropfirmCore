import type {
    IngestFillsMsg,
    IngestSnapshotMsg,
} from "@propfirmcore/contracts/ingest";
import {
    ingestFillsMsg,
    ingestSnapshotMsg,
} from "@propfirmcore/contracts/ingest";

export const ingestStream = "INGEST";
export const ingestConsumer = "worker";
export const ingestSnapshotSubject = "ingest.snapshot";
export const ingestFillsSubject = "ingest.fills";

export interface IngestPublish {
    fills: (msg: IngestFillsMsg) => Promise<void>;
    snapshot: (msg: IngestSnapshotMsg) => Promise<void>;
}

export const noopIngestPublish: IngestPublish = {
    snapshot: async () => undefined,
    fills: async () => undefined,
};

export function encodeMsg(msg: unknown): Uint8Array {
    return new TextEncoder().encode(JSON.stringify(msg));
}

export function decodeSnapshot(data: Uint8Array): IngestSnapshotMsg {
    return ingestSnapshotMsg.parse(JSON.parse(new TextDecoder().decode(data)));
}

export function decodeFills(data: Uint8Array): IngestFillsMsg {
    return ingestFillsMsg.parse(JSON.parse(new TextDecoder().decode(data)));
}
