import { z } from "zod";

export const ingestKeyCreatedSchema = z.object({
    ingestKey: z
        .string()
        .describe("The new Ingest key. Shown once; store it now."),
});

export const setBridgeKeyBodySchema = z.object({
    key: z
        .string()
        .min(1)
        .nullable()
        .describe("Bridge key to send as X-Api-Key. Null clears it."),
});
