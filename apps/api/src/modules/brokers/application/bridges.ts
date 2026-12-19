import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type { Db } from "@propfirmcore/db";
import { brokerOf } from "@propfirmcore/domain";
import type { Bridge } from "@/modules/brokers/domain/bridge.port.ts";
import type { BrokerSecrets } from "@/modules/brokers/infrastructure/credentials.ts";
import {
    bridgeHealth,
    bridgeKeysOf,
    brokerSecrets,
} from "@/modules/brokers/infrastructure/credentials.ts";
import { loopbackBridge } from "@/modules/brokers/infrastructure/loopback-bridge.ts";
import {
    createWebhookBridge,
    disabledBridge,
} from "@/modules/brokers/infrastructure/webhook-bridge.ts";

export const bridges: Record<string, Bridge> = {
    loopback: loopbackBridge,
};

/** The Bridge for a Broker in this request's Firm config. */
export type BridgeOf = (brokerId: string) => Bridge | undefined;

export function makeBridgeOf({
    firm,
    secrets,
    db,
}: {
    firm: FirmConfig;
    secrets: BrokerSecrets;
    db: Db;
}): BridgeOf {
    return (brokerId) => getBridge(firm, brokerId, secrets, db);
}

/** `db` counts failed deliveries; without it (tests) nothing is counted. */
export function getBridge(
    firm: FirmConfig,
    brokerId: string,
    secrets: BrokerSecrets = brokerSecrets,
    db?: Db
): Bridge | undefined {
    const broker = brokerOf(firm, brokerId);
    if (!broker) {
        return undefined;
    }
    if (broker.bridge.provider === "webhook") {
        if (!broker.bridge.url) {
            return undefined;
        }
        if (secrets.get(broker.id)?.bridgeDisabledAt) {
            return disabledBridge(broker.id);
        }
        return createWebhookBridge({
            url: broker.bridge.url,
            brokerId: broker.id,
            keys: bridgeKeysOf(secrets, broker.id),
            currency: firm.checkout.currency,
            health: db ? bridgeHealth(db, broker.id) : undefined,
        });
    }
    return bridges[broker.bridge.provider];
}
