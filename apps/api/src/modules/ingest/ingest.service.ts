import type {
    IngestFillsMsg,
    IngestSnapshotMsg,
} from "@propfirmcore/contracts/ingest";
import type { Infra } from "@/container.ts";
import { ingestFills, ingestSnapshot } from "./settle-ingest.ts";

/** Worker side: settle one message from the ingest stream. */
export function makeSettle({ db, firm }: Pick<Infra, "db" | "firm">) {
    return {
        snapshot: (msg: IngestSnapshotMsg) =>
            ingestSnapshot(db, firm, msg.accountId, msg),
        fills: (msg: IngestFillsMsg) =>
            ingestFills(db, firm, msg.accountId, msg.fills),
    };
}

export type Settle = ReturnType<typeof makeSettle>;
