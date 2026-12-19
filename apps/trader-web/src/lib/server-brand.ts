import { createBrandSource } from "@propfirmcore/ui/lib/brand-server";
import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";

let source: ReturnType<typeof createBrandSource> | undefined;

/** The API inside the deployment (Caddy fronts it for browsers). */
export function apiInternalUrl() {
    return (
        process.env.API_INTERNAL_URL ??
        `http://localhost:${process.env.API_PORT ?? 3000}`
    );
}

/** The brand for the HTML shell, fetched by the Start server (Caddy fronts both). */
export const getServerBrand = createServerFn({ method: "GET" }).handler(() => {
    source ??= createBrandSource({
        url: apiInternalUrl(),
        // e2e sets 0 so a saved brand shows on the next page load.
        ttlMs: Number(process.env.BRAND_TTL_MS ?? 10_000),
    });
    // The API picks the Brand from the browser's host, which Caddy forwards.
    return source(
        getRequestHeader("x-forwarded-host")?.split(",")[0] ??
            getRequestHeader("host")
    );
});
