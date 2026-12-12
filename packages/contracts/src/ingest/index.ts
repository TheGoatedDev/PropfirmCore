import { z } from "zod";
import {
    currencyCodeSchema,
    fromMinor,
    minorUnitsSchema,
    toMinor,
} from "#/shared/index.ts";

export const assetClasses = ["fx", "futures", "crypto", "equity"] as const;
export const fillSides = ["buy", "sell"] as const;

/** Broker timestamps cross a trust boundary: ISO 8601 in UTC only. */
const utcTimestamp = z.iso
    .datetime()
    .describe("ISO 8601 timestamp in UTC, such as 2026-01-01T00:00:00Z.");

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
    openedAt: utcTimestamp,
    closedAt: utcTimestamp.nullable(),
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
    ts: utcTimestamp,
    multiplier: z.number(),
    tickSize: z.number(),
    currency: z.string().min(1),
});

export const snapshotSchema = z.object({
    externalId: z.string().min(1),
    equity: z.number(),
    balance: z.number(),
    ts: utcTimestamp,
    positions: z.array(positionSchema),
});

/**
 * Money on the wire, here too: equity, balance and realized P&L are integer
 * minor units of `currency`, the firm's checkout currency. The domain and the
 * NATS payloads keep major units.
 */
export const positionWireSchema = positionSchema.extend({
    realizedPnl: minorUnitsSchema.optional(),
});
export const snapshotWireSchema = snapshotSchema.extend({
    equity: minorUnitsSchema,
    balance: minorUnitsSchema,
    currency: currencyCodeSchema,
    positions: z.array(positionWireSchema),
});

/** A fill's `currency` is the instrument's quote currency, an ISO 4217 code. */
export const fillWireSchema = fillSchema.extend({
    currency: currencyCodeSchema,
});

export type SnapshotWire = z.infer<typeof snapshotWireSchema>;

export function snapshotToWire<S extends Snapshot>(
    snapshot: S,
    currency: string,
): S & SnapshotWire {
    const cur = currency.toUpperCase();
    return {
        ...snapshot,
        equity: toMinor(snapshot.equity, cur),
        balance: toMinor(snapshot.balance, cur),
        currency: cur,
        positions: snapshot.positions.map((p) => ({
            ...p,
            ...(p.realizedPnl === undefined
                ? {}
                : { realizedPnl: toMinor(p.realizedPnl, cur) }),
        })),
    };
}

/** Wire snapshot back to major units; `currency` is dropped. */
export function snapshotFromWire<S extends SnapshotWire>(
    wire: S,
): Omit<S, "currency"> {
    const { currency, ...rest } = wire;
    return {
        ...rest,
        equity: fromMinor(wire.equity, currency),
        balance: fromMinor(wire.balance, currency),
        positions: wire.positions.map((p) => ({
            ...p,
            ...(p.realizedPnl === undefined
                ? {}
                : { realizedPnl: fromMinor(p.realizedPnl, currency) }),
        })),
    };
}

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
    fills: z.array(fillWireSchema).min(1),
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
