import { type BrandView, brandViewSchema } from "@propfirmcore/contracts/brand";

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * Server side: the Firm's public brand for the HTML shell. Kept in memory for
 * `ttlMs`; a slow or failed API gives null so the page still renders neutral.
 */
export function createBrandSource({
    url,
    fetch = globalThis.fetch,
    ttlMs = 10_000,
    timeoutMs = 500,
    now = Date.now,
}: {
    url: string;
    fetch?: Fetch;
    ttlMs?: number;
    timeoutMs?: number;
    now?: () => number;
}): () => Promise<BrandView | null> {
    let hit: { at: number; brand: BrandView } | undefined;
    return async () => {
        if (hit && now() - hit.at < ttlMs) return hit.brand;
        try {
            const res = await fetch(`${url}/v1/firm/brand`, {
                signal: AbortSignal.timeout(timeoutMs),
            });
            if (!res.ok) return null;
            // Validated: its values end up inside the HTML.
            const parsed = brandViewSchema.safeParse(await res.json());
            if (!parsed.success) return null;
            hit = { at: now(), brand: parsed.data };
            return parsed.data;
        } catch {
            return null;
        }
    };
}
