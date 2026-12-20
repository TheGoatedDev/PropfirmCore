import {
    enableBridge as enableBridgeCall,
    getFirm,
    replaceBridgeKey,
    replaceFirm,
    revokeIngestKey as revokeIngestKeyCall,
    rotateIngestKey as rotateIngestKeyCall,
} from "@propfirmcore/api-client";
import type { FirmConfigWrite, FirmView } from "@propfirmcore/contracts/firm";
import {
    firmConfigWriteSchema,
    firmFromWire,
    firmToWire,
    firmViewWireSchema,
    refineFirmConfig,
} from "@propfirmcore/contracts/firm";
import { z } from "zod";

export function cleanFirm(cfg: FirmConfigWrite): FirmConfigWrite {
    return {
        ...cfg,
        products: cfg.products.map((p) => {
            if (p.phases.some((ph) => ph.kind === "funded")) {
                return p;
            }
            const { payout: _, ...rest } = p;
            return rest;
        }),
    };
}

async function fetchFirmVersion(): Promise<{ firm: FirmView; etag: string }> {
    const res = await getFirm({ throwOnError: false });
    if (res.error) {
        throw res.error;
    }
    // Phase money is minor units on the wire; the editor works in major units.
    return {
        firm: firmFromWire(firmViewWireSchema.parse(res.data)),
        etag: res.response.headers.get("etag") ?? "",
    };
}

export async function fetchFirm(): Promise<FirmView> {
    return (await fetchFirmVersion()).firm;
}

// The admin form is an edge: the cross-field checks go on here.
const firmConfigWriteInput =
    firmConfigWriteSchema.superRefine(refineFirmConfig);

export async function saveFirmSlice(
    patch: (firm: FirmView) => FirmConfigWrite
): Promise<FirmView> {
    // The slice applies to the live config; If-Match refuses a write in between.
    const { firm: current, etag } = await fetchFirmVersion();
    let next: FirmConfigWrite;
    try {
        next = firmConfigWriteInput.parse(cleanFirm(patch(current)));
    } catch (err) {
        // A ZodError's message is its issues as JSON; show the first one.
        const first =
            err instanceof z.ZodError ? err.issues[0]?.message : undefined;
        const message =
            first ?? (err instanceof Error ? err.message : "Invalid firm");
        throw new Error(message, { cause: err });
    }
    const data = await replaceFirm({
        body: firmToWire(next),
        headers: { "if-match": etag },
    });
    return firmFromWire(firmViewWireSchema.parse(data));
}

/** Returns the new Ingest key. Shown once. */
export async function rotateIngestKey(brokerId: string): Promise<string> {
    const data = await rotateIngestKeyCall({ path: { id: brokerId } });
    return data.ingestKey;
}

export async function revokeIngestKey(brokerId: string): Promise<void> {
    await revokeIngestKeyCall({ path: { id: brokerId } });
}

export async function setBridgeKey(
    brokerId: string,
    key: string | null
): Promise<void> {
    await replaceBridgeKey({
        path: { id: brokerId },
        body: { bridgeKey: key },
    });
}

export async function enableBridge(brokerId: string): Promise<void> {
    await enableBridgeCall({ path: { id: brokerId } });
}
