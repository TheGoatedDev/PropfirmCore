import type { BrokerView } from "@propfirmcore/contracts/firm";
import { brokerOf } from "@propfirmcore/domain";
import { event } from "@propfirmcore/telemetry";
import type { ResultAsync } from "neverthrow";
import { errAsync } from "neverthrow";
import type { Infra } from "@/container.ts";
import {
    enableBridge,
    loadBrokerSecrets,
    revokeIngestKey,
    rotateIngestKey,
    setBridgeKey,
} from "@/modules/brokers/infrastructure/credentials.ts";
import { brokerView } from "./broker-view.ts";

/** Broker credentials; every write reloads this process's key cache. */
export function makeBrokers({
    db,
    auth,
    firm,
    secrets,
}: Pick<Infra, "db" | "auth" | "firm" | "secrets">) {
    const reload = async <T>(value: T) => {
        await loadBrokerSecrets(db, secrets);
        return value;
    };
    return {
        async view(id: string): Promise<BrokerView | undefined> {
            await loadBrokerSecrets(db, secrets);
            const broker = firm.brokers.find((b) => b.id === id);
            return broker && brokerView(broker, secrets);
        },
        rotateIngestKey(id: string): ResultAsync<string, "not_found"> {
            event.set({ "app.broker.id": id });
            return rotateIngestKey(db, auth, id).map(reload);
        },
        revokeIngestKey(id: string): ResultAsync<void, "not_found"> {
            event.set({ "app.broker.id": id });
            return revokeIngestKey(db, id).map(reload);
        },
        setBridgeKey(
            id: string,
            key: string | null
        ): ResultAsync<void, "not_found" | "bridge_not_webhook"> {
            event.set({
                "app.broker.id": id,
                "app.broker.bridge_key_set": key !== null,
            });
            const broker = brokerOf(firm, id);
            if (!broker) {
                return errAsync("not_found" as const);
            }
            if (broker.bridge.provider !== "webhook" && key !== null) {
                return errAsync("bridge_not_webhook" as const);
            }
            return setBridgeKey(db, id, key).map(reload);
        },
        enableBridge(id: string): ResultAsync<void, "not_found"> {
            event.set({ "app.broker.id": id });
            if (!brokerOf(firm, id)) {
                return errAsync("not_found" as const);
            }
            return enableBridge(db, id).map(reload);
        },
    };
}

export type Brokers = ReturnType<typeof makeBrokers>;
