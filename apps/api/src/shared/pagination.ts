import type { CursorPage } from "@propfirmcore/contracts/shared";
import { type AnyColumn, asc, desc, type SQL, sql } from "drizzle-orm";
import { Problem } from "./problem.ts";

export type CursorQuery = { limit: number; cursor?: string };

/** Rows strictly after the cursor, for a list ordered by `cols` ascending. */
export function afterCursor(
    cols: AnyColumn[],
    cursor: string | undefined,
): SQL | undefined {
    if (!cursor) return undefined;
    let values: unknown;
    try {
        values = JSON.parse(Buffer.from(cursor, "base64url").toString());
    } catch {
        values = undefined;
    }
    if (!Array.isArray(values) || values.length !== cols.length) {
        throw new Problem(
            422,
            "invalid_cursor",
            "The cursor is not one this list issued.",
        );
    }
    return sql`(${sql.join(cols, sql`, `)}) > (${sql.join(
        values.map((v) => sql`${v}`),
        sql`, `,
    )})`;
}

/** `rows` was fetched with `limit + 1`; the extra row means more remain. */
export function toPage<R>(
    rows: R[],
    limit: number,
    keyOf: (row: R) => unknown[],
): CursorPage<R> {
    const data = rows.slice(0, limit);
    const last = data.at(-1);
    return {
        data,
        nextCursor:
            rows.length > limit && last
                ? Buffer.from(JSON.stringify(keyOf(last))).toString("base64url")
                : null,
    };
}

/** `?sort=-field` as a Drizzle order. */
export function orderOf<F extends string>(
    sort: F | `-${F}`,
    columns: Record<F, AnyColumn>,
) {
    const desc_ = sort.startsWith("-");
    const col = columns[(desc_ ? sort.slice(1) : sort) as F];
    return desc_ ? desc(col) : asc(col);
}
