import type { FirmConfig } from "@propfirmcore/contracts/firm";
import { brokerOf } from "@propfirmcore/domain";
import type { Bridge } from "./bridge.port.ts";
import {
    type BrokerSecrets,
    bridgeKeyOf,
    brokerSecrets,
} from "./credentials.ts";
import { loopbackBridge } from "./loopback-bridge.ts";
import { createWebhookBridge } from "./webhook-bridge.ts";

export const bridges: Record<string, Bridge> = {
    loopback: loopbackBridge,
};

/** The Bridge for a Broker in this request's Firm config. */
export type BridgeOf = (brokerId: string) => Bridge | undefined;

export function makeBridgeOf({
    firm,
    secrets,
}: {
    firm: FirmConfig;
    secrets: BrokerSecrets;
}): BridgeOf {
    return (brokerId) => getBridge(firm, brokerId, secrets);
}

export function getBridge(
    firm: FirmConfig,
    brokerId: string,
    secrets: BrokerSecrets = brokerSecrets,
): Bridge | undefined {
    const broker = brokerOf(firm, brokerId);
    if (!broker) return undefined;
    if (broker.bridge.provider === "webhook") {
        return broker.bridge.url
            ? createWebhookBridge(
                  broker.bridge.url,
                  bridgeKeyOf(secrets, broker.id),
                  firm.checkout.currency,
              )
            : undefined;
    }
    return bridges[broker.bridge.provider];
}
