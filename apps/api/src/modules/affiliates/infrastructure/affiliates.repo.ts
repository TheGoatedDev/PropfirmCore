import type { AffiliateMe } from "@propfirmcore/contracts/affiliates";
import { referralCodeSchema } from "@propfirmcore/contracts/affiliates";
import type { Db } from "@propfirmcore/db";
import { affiliates, payments, user } from "@propfirmcore/db";
import { and, eq, exists, inArray, isNull } from "drizzle-orm";
import type { CreatedAtQuery } from "@/shared/pagination.ts";
import { byCreatedAt, toPage } from "@/shared/pagination.ts";

type Row = typeof affiliates.$inferSelect;

export function affiliateOut(row: Row): AffiliateMe {
    return {
        code: row.code,
        disabled: row.disabledAt !== null,
        createdAt: row.createdAt.toISOString(),
    };
}

export async function findAffiliate(
    db: Db,
    userId: string
): Promise<Row | undefined> {
    const [row] = await db
        .select()
        .from(affiliates)
        .where(eq(affiliates.userId, userId))
        .limit(1);
    return row;
}

/** Inserts unless the User or the code exists; true when it inserted. */
export async function insertAffiliate(
    db: Db,
    userId: string,
    code: string
): Promise<boolean> {
    const rows = await db
        .insert(affiliates)
        .values({ userId, code })
        .onConflictDoNothing()
        .returning({ userId: affiliates.userId });
    return rows.length > 0;
}

/** The Affiliate a code names, when it is well formed and not disabled. */
export async function activeAffiliateByCode(
    db: Db,
    raw: string
): Promise<Row | undefined> {
    const code = referralCodeSchema.safeParse(raw.trim().toUpperCase());
    if (!code.success) {
        return undefined;
    }
    const [row] = await db
        .select()
        .from(affiliates)
        .where(
            and(eq(affiliates.code, code.data), isNull(affiliates.disabledAt))
        )
        .limit(1);
    return row;
}

/** Users referred by `affiliateId`, by sign-up time. */
/** Statuses a Payment only reaches by being paid first. */
const everPaid = ["paid", "disputed", "refunded", "charged_back"] as const;

export async function listReferrals(
    db: Db,
    affiliateId: string,
    page: CreatedAtQuery
) {
    const order = byCreatedAt(
        { createdAt: user.referredAt, id: user.id },
        page
    );
    const rows = await db
        .select({
            id: user.id,
            createdAt: user.referredAt,
            purchased: exists(
                db
                    .select({ one: payments.id })
                    .from(payments)
                    .where(
                        and(
                            eq(payments.userId, user.id),
                            inArray(payments.status, everPaid)
                        )
                    )
            ),
        })
        .from(user)
        .where(and(eq(user.referredById, affiliateId), order.where))
        .orderBy(...order.orderBy)
        .limit(page.limit + 1);
    const { data, nextCursor } = toPage(
        // referredAt is set on every referred User.
        rows as { id: string; createdAt: Date; purchased: boolean }[],
        page.limit,
        order.keyOf
    );
    return {
        data: data.map((r) => ({
            joinedAt: r.createdAt.toISOString(),
            purchased: r.purchased,
        })),
        nextCursor,
    };
}
