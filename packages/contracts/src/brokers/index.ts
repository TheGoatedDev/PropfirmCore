import { z } from "zod";
import { currencyCodeSchema, minorUnitsSchema } from "#/shared/index.ts";

export const ingestKeyCreatedSchema = z.object({
    ingestKey: z
        .string()
        .describe("The new Ingest key. Shown once; store it now."),
});

export const setBridgeKeyBodySchema = z.object({
    bridgeKey: z
        .string()
        .min(1)
        .nullable()
        .describe(
            "Bridge key, the Standard Webhooks secret every bridge call is signed with. Null clears it.",
        ),
});

const account = z.object({ accountId: z.string().min(1) });
const money = account.extend({
    amount: minorUnitsSchema,
    currency: currencyCodeSchema,
});

/**
 * What the API POSTs to a webhook bridge, as a Standard Webhooks payload
 * (`{ type, timestamp, data }`, signed with the Bridge key). Money is integer
 * minor units of `currency`.
 */
export const bridgeEventSchema = z.discriminatedUnion("type", [
    z.object({ type: z.literal("account.withdrawn"), data: money }),
    z.object({ type: z.literal("account.deposited"), data: money }),
    z.object({ type: z.literal("account.frozen"), data: account }),
    z.object({ type: z.literal("account.unfrozen"), data: account }),
    z.object({
        type: z.literal("account.provisioned"),
        data: account.extend({
            balance: minorUnitsSchema,
            currency: currencyCodeSchema,
        }),
    }),
    z.object({
        type: z.literal("position.closed"),
        data: account.extend({ positionId: z.string().min(1) }),
    }),
]);
export const bridgePayloadSchema = z.intersection(
    bridgeEventSchema,
    z.object({ timestamp: z.iso.datetime() }),
);
export type BridgeEvent = z.infer<typeof bridgeEventSchema>;
export type BridgePayload = z.infer<typeof bridgePayloadSchema>;

/** A provision answer: the broker login the trader gets. */
export const bridgeProvisionedSchema = z.object({
    login: z.string(),
    password: z.string(),
});
