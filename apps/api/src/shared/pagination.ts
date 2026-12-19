import type { CursorPage } from "@propfirmcore/contracts/shared";
import { sortSchema } from "@propfirmcore/contracts/shared";
import { tradingAccountStatusSchema } from "@propfirmcore/contracts/trading-accounts";
import type { AnyColumn, SQL } from "drizzle-orm";
import { asc, desc, sql } from "drizzle-orm";
import { z } from "zod";
import { Problem } from "./problem.ts";

/*
 * List query strings. Coercion and defaults live here at the edge, not in
 * @propfirmcore/contracts: query values arrive as strings.
 */

/** `?limit&cursor` for cursor-paginated lists. */
export const cursorQuerySchema = z.object({
    limit: z.coerce.number().int().min(1).max(200).default(50),
    cursor: z.string().min(1).optional(),
});

/** `?limit&cursor&sort` for lists ordered by creation time. */
export const createdAtListQuerySchema = cursorQuerySchema.extend({
    sort: sortSchema(["createdAt"]).default("createdAt"),
});

const offsetQuery = {
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(10),
    q: z.string().optional(),
};

/** GET /users: an offset page for the admin table. */
export const listUsersQuerySchema = z.object({
    ...offsetQuery,
    sort: sortSchema(["email", "createdAt"]).default("-createdAt"),
    role: z.string().min(1).optional(),
    banned: z.enum(["true", "false"]).optional(),
});

/** GET /trading-accounts: an offset page for the admin table. */
export const listTradingAccountsQuerySchema = z.object({
    ...offsetQuery,
    sort: sortSchema(["id", "status", "equity", "productId", "userId"]).default(
        "id"
    ),
    status: tradingAccountStatusSchema.optional(),
});

/** GET /users/{id}/trading-accounts: a cursor list, for the trader's own table. */
export const listUserTradingAccountsQuerySchema = cursorQuerySchema.extend({
    status: tradingAccountStatusSchema.optional(),
});

export interface CursorQuery {
    cursor?: string;
    limit: number;
}
export type CreatedAtQuery = CursorQuery & { sort: "createdAt" | "-createdAt" };

const badCursor = "The cursor is not one this list issued.";

function decodeCursor(cursor: string, length: number): unknown[] {
    let values: unknown;
    try {
        values = JSON.parse(Buffer.from(cursor, "base64url").toString());
    } catch {
        values = undefined;
    }
    if (!Array.isArray(values) || values.length !== length) {
        throw new Problem(422, "invalid_cursor", badCursor, [
            { path: "cursor", message: badCursor },
        ]);
    }
    return values;
}

/** A cursor page over an in-memory list (Firm config, Roles), keyed by id. */
export function pageOf<R>(
    items: R[],
    page: CursorQuery,
    idOf: (row: R) => string
): CursorPage<R> {
    let start = 0;
    if (page.cursor) {
        const [id] = decodeCursor(page.cursor, 1);
        start = items.findIndex((r) => idOf(r) === id) + 1;
        if (start === 0) {
            throw new Problem(422, "invalid_cursor", badCursor, [
                { path: "cursor", message: badCursor },
            ]);
        }
    }
    return toPage(
        items.slice(start, start + page.limit + 1),
        page.limit,
        (r) => [idOf(r)]
    );
}

/** Rows strictly after the cursor, for a list ordered by `cols` in `dir`. */
export function afterCursor(
    cols: AnyColumn[],
    cursor: string | undefined,
    dir: "asc" | "desc" = "asc"
): SQL | undefined {
    if (!cursor) {
        return undefined;
    }
    const values = decodeCursor(cursor, cols.length);
    const op = dir === "asc" ? sql`>` : sql`<`;
    return sql`(${sql.join(cols, sql`, `)}) ${op} (${sql.join(
        values.map((v) => sql`${v}`),
        sql`, `
    )})`;
}

/** `rows` was fetched with `limit + 1`; the extra row means more remain. */
export function toPage<R>(
    rows: R[],
    limit: number,
    keyOf: (row: R) => unknown[]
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

/** Keyset page over (createdAt, id), oldest first or, with `-createdAt`, newest. */
export function byCreatedAt(
    cols: { createdAt: AnyColumn; id: AnyColumn },
    page: CreatedAtQuery
) {
    const dir = page.sort === "-createdAt" ? "desc" : "asc";
    const key = [cols.createdAt, cols.id];
    return {
        where: afterCursor(key, page.cursor, dir),
        orderBy: key.map(dir === "desc" ? desc : asc),
        keyOf: (r: { createdAt: Date; id: string }) => [
            r.createdAt.toISOString(),
            r.id,
        ],
    };
}

/** `?sort=-field` as a Drizzle order. */
export function orderOf<F extends string>(
    sort: F | `-${F}`,
    columns: Record<F, AnyColumn>
) {
    const desc_ = sort.startsWith("-");
    const col = columns[(desc_ ? sort.slice(1) : sort) as F];
    return desc_ ? desc(col) : asc(col);
}
