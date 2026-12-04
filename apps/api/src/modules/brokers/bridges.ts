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
              )
            : undefined;
    }
    return bridges[broker.bridge.provider];
}
