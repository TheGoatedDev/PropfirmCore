import type {
    IngestFillsMsg,
    IngestSnapshotMsg,
} from "@propfirmcore/contracts/ingest";
import type { Infra } from "@/container.ts";
import {
    ingestFills,
    ingestSnapshot,
} from "@/modules/ingest/application/settle-ingest.ts";

/** Worker side: settle one message from the ingest stream. */
export function makeSettle({
    db,
    firm,
    bridgeOf,
}: Pick<Infra, "db" | "firm" | "bridgeOf">) {
    return {
        snapshot: (msg: IngestSnapshotMsg) =>
            ingestSnapshot(db, firm, bridgeOf, msg.accountId, msg),
        fills: (msg: IngestFillsMsg) =>
            ingestFills(db, firm, bridgeOf, msg.accountId, msg.fills),
    };
}

export type Settle = ReturnType<typeof makeSettle>;
