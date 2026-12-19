import type { Actor } from "@propfirmcore/access/server";
import type { Db } from "@propfirmcore/db";
import { user } from "@propfirmcore/db";
import type { SQL } from "drizzle-orm";
import { and, asc, count, eq, ilike, or } from "drizzle-orm";
import { listScope, userOut } from "@/modules/users/domain/scope.ts";
import { orderOf } from "@/shared/pagination.ts";

const sortColumns = {
    email: user.email,
    createdAt: user.createdAt,
} as const;

export type UserListSort =
    | keyof typeof sortColumns
    | `-${keyof typeof sortColumns}`;

export async function listUsers(
    db: Db,
    input: {
        who: Actor;
        page: number;
        pageSize: number;
        q?: string;
        sort: UserListSort;
        role?: string;
        banned?: boolean;
    }
): Promise<{ data: ReturnType<typeof userOut>[]; total: number }> {
    const scope = listScope(input.who);
    if (scope === "none") {
        return { data: [], total: 0 };
    }

    const parts: (SQL | undefined)[] = [];
    const q = input.q?.trim();
    if (q) {
        const pattern = `%${q}%`;
        parts.push(
            or(
                ilike(user.email, pattern),
                ilike(user.name, pattern),
                ilike(user.id, pattern)
            )
        );
    }
    if (input.role) {
        parts.push(eq(user.role, input.role));
    }
    if (input.banned === true) {
        parts.push(eq(user.banned, true));
    }
    if (input.banned === false) {
        parts.push(eq(user.banned, false));
    }
    const where = parts.length ? and(...parts) : undefined;
    const order = orderOf(input.sort, sortColumns);
    const [rows, totals] = await Promise.all([
        db
            .select()
            .from(user)
            .where(where)
            .orderBy(order, asc(user.id))
            .limit(input.pageSize)
            .offset((input.page - 1) * input.pageSize),
        db.select({ n: count() }).from(user).where(where),
    ]);
    return {
        data: rows.map(userOut),
        total: totals[0]?.n ?? 0,
    };
}

export async function getUser(db: Db, id: string) {
    const rows = await db.select().from(user).where(eq(user.id, id)).limit(1);
    return rows[0] ? userOut(rows[0]) : undefined;
}
