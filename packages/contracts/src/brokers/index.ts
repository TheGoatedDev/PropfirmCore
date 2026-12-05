import { z } from "zod";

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
            "Bridge key, sent to the bridge as Authorization: Bearer. Null clears it.",
        ),
});
