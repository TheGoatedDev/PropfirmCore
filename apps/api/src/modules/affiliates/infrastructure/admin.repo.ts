import type { AffiliateAdmin } from "@propfirmcore/contracts/affiliates";
import type { Db } from "@propfirmcore/db";
import { affiliates, commissionEntries, user } from "@propfirmcore/db";
import { count, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { CreatedAtQuery } from "@/shared/pagination.ts";
import { byCreatedAt, toPage } from "@/shared/pagination.ts";
import { earningsOf } from "./ledger.repo.ts";

const referred = alias(user, "referred");

const columns = {
    userId: affiliates.userId,
    id: affiliates.userId,
    code: affiliates.code,
    disabledAt: affiliates.disabledAt,
    createdAt: affiliates.createdAt,
    email: user.email,
    name: user.name,
    role: user.role,
};

interface Row {
    code: string;
    createdAt: Date;
    disabledAt: Date | null;
    email: string;
    id: string;
    name: string;
    role: string;
    userId: string;
}

/** One Affiliate with its User's role, for Staff checks. */
export async function findAffiliateWithUser(
    db: Db,
    userId: string
): Promise<Row | undefined> {
    const [row] = await db
        .select(columns)
        .from(affiliates)
        .innerJoin(user, eq(user.id, affiliates.userId))
        .where(eq(affiliates.userId, userId))
        .limit(1);
    return row as Row | undefined;
}

async function referralCount(db: Db, userId: string): Promise<number> {
    const [row] = await db
        .select({ n: count() })
        .from(referred)
        .where(eq(referred.referredById, userId));
    return row?.n ?? 0;
}

export async function adminView(
    db: Db,
    row: Row,
    currency: string
): Promise<AffiliateAdmin> {
    const [earnings, referrals] = await Promise.all([
        earningsOf(db, row.userId, currency),
        referralCount(db, row.userId),
    ]);
    return {
        userId: row.userId,
        email: row.email,
        name: row.name,
        code: row.code,
        disabled: row.disabledAt !== null,
        createdAt: row.createdAt.toISOString(),
        referrals,
        earnings,
    };
}

// shortcut: two small queries per row; fine at a page of 50, move to one grouped query if lists grow.
export async function listAffiliatesAdmin(
    db: Db,
    page: CreatedAtQuery,
    currency: string
) {
    const order = byCreatedAt(
        { createdAt: affiliates.createdAt, id: affiliates.userId },
        page
    );
    const rows = (await db
        .select(columns)
        .from(affiliates)
        .innerJoin(user, eq(user.id, affiliates.userId))
        .where(order.where)
        .orderBy(...order.orderBy)
        .limit(page.limit + 1)) as Row[];
    const out = toPage(rows, page.limit, order.keyOf);
    return {
        data: await Promise.all(
            out.data.map((r) => adminView(db, r, currency))
        ),
        nextCursor: out.nextCursor,
    };
}

export async function setAffiliateDisabled(
    db: Db,
    userId: string,
    disabled: boolean
): Promise<void> {
    await db
        .update(affiliates)
        .set({ disabledAt: disabled ? new Date() : null })
        .where(eq(affiliates.userId, userId));
}

export async function insertAdjustment(
    db: Db,
    input: {
        affiliateId: string;
        amount: number;
        currency: string;
        note: string;
        staffId: string;
    }
): Promise<string> {
    const [row] = await db
        .insert(commissionEntries)
        .values({ ...input, kind: "adjustment" })
        .returning({ id: commissionEntries.id });
    if (!row) {
        throw new Error("adjustment insert returned no row");
    }
    return row.id;
}
