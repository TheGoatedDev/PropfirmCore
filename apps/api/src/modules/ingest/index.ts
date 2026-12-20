import { asFunction } from "awilix";
import { makeSettle } from "./application/ingest.service.ts";

export { retryDueCloses } from "./application/pending-closes.ts";
export {
    type IngestPublish,
    noopIngestPublish,
} from "./domain/ingest-bus.ts";
export { mountIngest } from "./infrastructure/ingest.routes.ts";
export {
    connectIngest,
    natsPublish,
    runIngestWorker,
} from "./infrastructure/nats-ingest-bus.ts";

export const ingestModule = {
    settle: asFunction(makeSettle).scoped(),
};
