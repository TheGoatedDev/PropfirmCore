import { asFunction } from "awilix";
import { makeSettle } from "./ingest.service.ts";

export { mountIngest } from "./ingest.routes.ts";
export {
    type IngestPublish,
    noopIngestPublish,
} from "./ingest-bus.ts";
export {
    connectIngest,
    natsPublish,
    runIngestWorker,
} from "./nats-ingest-bus.ts";

export const ingestModule = {
    settle: asFunction(makeSettle).scoped(),
};
