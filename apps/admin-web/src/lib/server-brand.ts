import { createBrandSource } from "@propfirmcore/ui/lib/brand-server";
import { createServerFn } from "@tanstack/react-start";

let source: ReturnType<typeof createBrandSource> | undefined;

/** The brand for the HTML shell, fetched by the Start server (Caddy fronts both). */
export const getServerBrand = createServerFn({ method: "GET" }).handler(() => {
    source ??= createBrandSource({
        url:
            process.env.API_INTERNAL_URL ??
            `http://localhost:${process.env.API_PORT ?? 3000}`,
        // e2e sets 0 so a saved brand shows on the next page load.
        ttlMs: Number(process.env.BRAND_TTL_MS ?? 10_000),
    });
    return source();
});
