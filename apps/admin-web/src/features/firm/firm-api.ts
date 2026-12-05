import {
    getFirm,
    replaceBridgeKey,
    replaceFirm,
    revokeIngestKey as revokeIngestKeyCall,
    rotateIngestKey as rotateIngestKeyCall,
} from "@propfirmcore/api-client";
import {
    type FirmConfigWrite,
    type FirmView,
    firmFromWire,
    firmToWire,
    firmViewWireSchema,
    parseFirmConfigWrite,
} from "@propfirmcore/contracts/firm";

export function cleanFirm(cfg: FirmConfigWrite): FirmConfigWrite {
    return {
        ...cfg,
        products: cfg.products.map((p) => {
            if (p.phases.some((ph) => ph.kind === "funded")) return p;
            const { payout: _, ...rest } = p;
            return rest;
        }),
    };
}

export async function fetchFirm(): Promise<FirmView> {
    const data = await getFirm();
    // Phase money is minor units on the wire; the editor works in major units.
    return firmFromWire(firmViewWireSchema.parse(data));
}

export async function saveFirmSlice(
    patch: (firm: FirmView) => FirmConfigWrite,
): Promise<FirmView> {
    const current = await fetchFirm();
    let next: FirmConfigWrite;
    try {
        next = parseFirmConfigWrite(cleanFirm(patch(current)));
    } catch (err) {
        throw new Error(err instanceof Error ? err.message : "Invalid firm");
    }
    const data = await replaceFirm({ body: firmToWire(next) });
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
    key: string | null,
): Promise<void> {
    await replaceBridgeKey({
        path: { id: brokerId },
        body: { bridgeKey: key },
    });
}
