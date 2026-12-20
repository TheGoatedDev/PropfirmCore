import { brandView } from "@propfirmcore/contracts/brand";
import { firmFromWire, firmToWire } from "@propfirmcore/contracts/firm";
import { event } from "@propfirmcore/telemetry";
import type { Infra } from "@/container.ts";
import { loadBrokerSecrets } from "@/modules/brokers/index.ts";
import type { replaceFirm } from "./firm.repo.ts";
import { firmView } from "./firm.routes.ts";
import { replaceFirmConfig } from "./replace-firm-config.ts";

export function makeFirm({
    brand,
    db,
    firm,
    firmHolder,
    secrets,
}: Pick<Infra, "brand" | "db" | "firm" | "firmHolder" | "secrets">) {
    return {
        /** The Firm config this request saw, on the wire. */
        view() {
            return firmToWire(firmView(firm, secrets));
        },
        /** Public fields of the Brand this request's host picked. */
        brand() {
            return brandView(firm.name, brand, firm.brands);
        },
        /** The live config now, which If-Match is checked against. */
        liveView() {
            return firmToWire(firmView(firmHolder.current, secrets));
        },
        /** Replace the live config; this process picks it up at once. */
        replace(body: Parameters<typeof replaceFirm>[1]) {
            event.set({
                "app.firm.id": body.id,
                "app.firm.product_count": body.products.length,
                "app.firm.broker_count": body.brokers.length,
            });
            return replaceFirmConfig(
                db,
                firmHolder.current,
                firmFromWire(body)
            ).map(async (live) => {
                firmHolder.current = live;
                await loadBrokerSecrets(db, secrets);
                return firmToWire(firmView(live, secrets));
            });
        },
    };
}

export type Firm = ReturnType<typeof makeFirm>;
