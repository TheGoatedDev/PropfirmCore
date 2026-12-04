import { z } from "zod";

/** `{id}` path parameter. */
export const idParamSchema = z.object({ id: z.string().min(1) });

/** `?limit&cursor` for cursor-paginated lists. */
export const cursorQuerySchema = z.object({
    limit: z.coerce.number().int().min(1).max(200).default(50),
    cursor: z.string().min(1).optional(),
});

/** A cursor-paginated list: follow `nextCursor` until it is null. */
export function cursorPageSchema<T extends z.ZodType>(item: T) {
    return z.object({
        data: z.array(item),
        nextCursor: z.string().nullable(),
    });
}

/** An offset-paginated admin table that jumps to a page. */
export function offsetPageSchema<T extends z.ZodType>(item: T) {
    return z.object({
        data: z.array(item),
        total: z.number().int(),
    });
}

/** `?sort=field` or `?sort=-field` (descending) over the given fields. */
export function sortSchema<const F extends string>(fields: readonly F[]) {
    return z.enum(fields.flatMap((f) => [f, `-${f}`]) as [F | `-${F}`]);
}

export type CursorPage<T> = { data: T[]; nextCursor: string | null };
