import type { BrandView } from "@propfirmcore/contracts/brand";
import { brandViewSchema } from "@propfirmcore/contracts/brand";
import { event } from "@propfirmcore/telemetry";

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** Hosts come from the request, so the cache keeps only this many. */
const maxHosts = 64;

/**
 * Server side: the public Brand for the HTML shell, per host (the API picks
 * the Brand from the forwarded host). Kept in memory for `ttlMs`; a slow or
 * failed API gives null so the page still renders neutral.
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
}): (host?: string | null) => Promise<BrandView | null> {
    const hits = new Map<string, { at: number; brand: BrandView }>();
    return async (host) => {
        const key = host?.toLowerCase() ?? "";
        const hit = hits.get(key);
        if (hit && now() - hit.at < ttlMs) {
            event.set({ "app.brand.cache": "hit" });
            return hit.brand;
        }
        const brand = await load(host);
        event.set({ "app.brand.cache": brand ? "miss" : "error" });
        if (brand) {
            hits.delete(key);
            hits.set(key, { at: now(), brand });
            if (hits.size > maxHosts) {
                hits.delete(hits.keys().next().value ?? "");
            }
        }
        return brand;
    };

    async function load(host?: string | null): Promise<BrandView | null> {
        try {
            const res = await fetch(`${url}/v1/firm/brand`, {
                signal: AbortSignal.timeout(timeoutMs),
                ...(host ? { headers: { "x-forwarded-host": host } } : {}),
            });
            if (!res.ok) {
                return null;
            }
            // Validated: its values end up inside the HTML.
            const parsed = brandViewSchema.safeParse(await res.json());
            if (!parsed.success) {
                return null;
            }
            return parsed.data;
        } catch {
            return null;
        }
    }
}
