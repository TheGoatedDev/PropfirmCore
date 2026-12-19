import { z } from "zod";

/** URL search shared by every table: filter text, 1-based page, page size. */
export const tableSearchSchema = z.object({
    q: z.string().default("").catch(""),
    page: z.number().int().min(1).default(1).catch(1),
    pageSize: z.number().int().min(1).default(10).catch(10),
});

/** Defaults left out of the URL (`stripSearchParams`). */
export const tableSearchDefaults = { q: "", page: 1, pageSize: 10 };

/** A search update: `page` is the 0-based table index, `null` clears a key. */
export type SearchPatch<S> = {
    [K in keyof S]?: S[K] | null;
};

export function applySearch<S extends { page: number }>(
    prev: S,
    patch: SearchPatch<S>
): S {
    const next: Record<string, unknown> = { ...prev };
    for (const [key, value] of Object.entries(patch)) {
        if (value === null) {
            next[key] = undefined;
        } else if (key === "page") {
            next[key] = (value as number) + 1;
        } else {
            next[key] = value;
        }
    }
    return next as S;
}
