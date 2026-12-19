import type { Broker, BrokerView } from "@propfirmcore/contracts/firm";
import type { BrokerSecrets } from "@/modules/brokers/infrastructure/credentials.ts";

/** A configured Broker plus which credentials it has, never the keys. */
export function brokerView(b: Broker, secrets: BrokerSecrets): BrokerView {
    const s = secrets.get(b.id);
    return {
        ...b,
        hasIngestKey: s?.hasIngestKey ?? false,
        hasBridgeKey: Boolean(s?.bridgeKey),
        bridgeDisabledAt: s?.bridgeDisabledAt?.toISOString() ?? null,
    };
}
