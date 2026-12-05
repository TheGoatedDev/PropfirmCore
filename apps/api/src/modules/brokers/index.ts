import { asFunction } from "awilix";
import { makeBridgeOf } from "./bridges.ts";
import { makeBrokers } from "./brokers.service.ts";

export type { Bridge } from "./bridge.port.ts";
export type { BridgeOf } from "./bridges.ts";
export { mountBrokerCredentials } from "./brokers.routes.ts";
export type { Brokers } from "./brokers.service.ts";
export {
    type BrokerSecrets,
    brokerSecrets,
    hashKey,
    ingestKeyPrefix,
    loadBrokerSecrets,
    matchIngestKey,
} from "./credentials.ts";

export const brokersModule = {
    bridgeOf: asFunction(makeBridgeOf).scoped(),
    brokers: asFunction(makeBrokers).scoped(),
};
