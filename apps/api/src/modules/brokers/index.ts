import { asFunction } from "awilix";
import { makeBridgeOf } from "./application/bridges.ts";
import { makeBrokers } from "./application/brokers.service.ts";

export type { BridgeOf } from "./application/bridges.ts";
export { brokerView } from "./application/broker-view.ts";
export type { Brokers } from "./application/brokers.service.ts";
export type { Bridge } from "./domain/bridge.port.ts";
export { mountBrokerCredentials } from "./infrastructure/brokers.routes.ts";
export {
    type BrokerSecrets,
    brokerSecrets,
    hashKey,
    ingestKeyPrefix,
    loadBrokerSecrets,
    putIngestKey,
} from "./infrastructure/credentials.ts";

export const brokersModule = {
    bridgeOf: asFunction(makeBridgeOf).scoped(),
    brokers: asFunction(makeBrokers).scoped(),
};
