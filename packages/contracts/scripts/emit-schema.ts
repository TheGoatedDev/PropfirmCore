// Writes gen/schema/bridge.json: the JSON Schema of every payload an external
// bridge sends or receives. `generate` turns it into Python models.
import { writeFileSync } from "node:fs";
import { z } from "zod";
import { bridgeEventSchema, bridgeProvisionedSchema } from "#/brokers/index.ts";
import {
    fillsAcceptedSchema,
    ingestFillsBodySchema,
    snapshotAcceptedSchema,
    snapshotWireSchema,
} from "#/ingest/index.ts";
import { tradingAccountWireSchema } from "#/trading-accounts/index.ts";

// Name each bridge event after its type (`account.withdrawn` is
// AccountWithdrawn). Events that share a data shape share its name.
const DATA_NAMES: Record<string, string> = {
    "account.withdrawn": "MoneyData",
    "account.deposited": "MoneyData",
    "account.frozen": "AccountData",
    "account.unfrozen": "AccountData",
    "account.provisioned": "ProvisionData",
    "position.closed": "CloseData",
};
const names = z.registry<{ id: string }>();
for (const option of bridgeEventSchema.options) {
    const type = option.shape.type.value;
    const dataName = DATA_NAMES[type];
    if (!dataName) {
        throw new Error(`name the data of bridge event ${type}`);
    }
    names.add(option, {
        id: type
            .split(".")
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
            .join(""),
    });
    if (!names.has(option.shape.data)) {
        names.add(option.shape.data, { id: dataName });
    }
}

const schemas = {
    BridgeEvent: bridgeEventSchema,
    BridgeProvisioned: bridgeProvisionedSchema,
    SnapshotWire: snapshotWireSchema,
    IngestFillsBody: ingestFillsBodySchema,
    SnapshotAccepted: snapshotAcceptedSchema,
    FillsAccepted: fillsAcceptedSchema,
    TradingAccountWire: tradingAccountWireSchema,
};

const shared: Record<string, unknown> = {};
const $defs: Record<string, unknown> = Object.fromEntries(
    Object.entries(schemas).map(([name, schema]) => {
        const {
            $schema: _,
            $defs: defs,
            ...json
        } = z.toJSONSchema(schema, {
            io: "input",
            unrepresentable: "any",
            metadata: names,
            uri: (id) => `#/$defs/${id}`,
        });
        Object.assign(shared, defs);
        return [name, json];
    })
);
Object.assign($defs, shared);

writeFileSync(
    new URL("../gen/schema/bridge.json", import.meta.url),
    `${JSON.stringify({ $schema: "https://json-schema.org/draft/2020-12/schema", $defs }, null, 4)}\n`
);
