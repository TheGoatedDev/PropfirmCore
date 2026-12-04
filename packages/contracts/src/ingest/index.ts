import { z } from "zod";

export const assetClasses = ["fx", "futures", "crypto", "equity"] as const;
export const fillSides = ["buy", "sell"] as const;

export const assetClassSchema = z.enum(assetClasses);

export const sessionSchema = z.object({
    open: z.string().min(1),
    close: z.string().min(1),
    tz: z.string().min(1),
    days: z.array(z.number().int().min(0).max(6)),
});

export const instrumentSchema = z.object({
    symbol: z.string().min(1),
    class: assetClassSchema,
    tickSize: z.number(),
    multiplier: z.number(),
    currency: z.string().min(1),
    sessions: z.array(sessionSchema).optional(),
});

export const positionSchema = z.object({
    id: z.string().min(1),
    symbol: z.string().min(1),
    class: assetClassSchema,
    qty: z.number(),
    avgPrice: z.number(),
    openedAt: z.string().min(1),
    closedAt: z.string().min(1).nullable(),
    realizedPnl: z.number().optional(),
});

export const fillSideSchema = z.enum(fillSides);

export const fillSchema = z.object({
    externalId: z.string().min(1),
    positionId: z.string().min(1),
    symbol: z.string().min(1),
    class: assetClassSchema,
    qty: z.number(),
    price: z.number(),
    side: fillSideSchema,
    ts: z.string().min(1),
    multiplier: z.number(),
    tickSize: z.number(),
    currency: z.string().min(1),
});

export const snapshotSchema = z.object({
    externalId: z.string().min(1),
    equity: z.number(),
    balance: z.number(),
    ts: z.string().min(1),
    positions: z.array(positionSchema),
});

/** NATS payload on `ingest.snapshot`. */
export const ingestSnapshotMsg = snapshotSchema.extend({
    accountId: z.string().min(1),
});

/** NATS payload on `ingest.fills`. */
export const ingestFillsMsg = z.object({
    accountId: z.string().min(1),
    fills: z.array(fillSchema).min(1),
});

export const ingestFillsBodySchema = z.object({
    fills: z.array(fillSchema).min(1),
});

export const snapshotAcceptedSchema = z.object({
    accountId: z.string(),
    externalId: z.string(),
});

export const fillsAcceptedSchema = z.object({
    accountId: z.string(),
    externalIds: z.array(z.string()),
});

export type AssetClass = z.infer<typeof assetClassSchema>;
export type Session = z.infer<typeof sessionSchema>;
export type Instrument = z.infer<typeof instrumentSchema>;
export type Position = z.infer<typeof positionSchema>;
export type Fill = z.infer<typeof fillSchema>;
export type Snapshot = z.infer<typeof snapshotSchema>;
export type IngestSnapshotMsg = z.infer<typeof ingestSnapshotMsg>;
export type IngestFillsMsg = z.infer<typeof ingestFillsMsg>;
