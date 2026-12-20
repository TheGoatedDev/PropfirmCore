import { createId } from "@paralleldrive/cuid2";
import type { Db } from "@propfirmcore/db";
import {
    affiliates,
    commissionEntries,
    commissionPayouts,
    createDb,
    payments,
    tradingAccountFromRow,
    tradingAccounts,
    user,
} from "@propfirmcore/db";
import { and, eq, isNull } from "drizzle-orm";
import { inject } from "vitest";
import { newReferralCode } from "@/modules/affiliates/domain/referral-code.ts";
import type { BridgeOf } from "@/modules/brokers/index.ts";
import { defaultFirmPath, loadFirmFromPath } from "@/modules/firm/index.ts";

/** Service-level checkout tests: the shared int DB, the example firm, a stub bridge. */
export function lifecycleFixture() {
    const { db, pool } = createDb(inject("databaseUrl"));
    const firm = loadFirmFromPath(defaultFirmPath());
    let provisions = 0;
    const bridgeOf = (() => ({
        provision: async () => {
            provisions += 1;
            // A slow bridge, so concurrent events overlap.
            await new Promise((r) => setTimeout(r, 50));
            return { login: "l", password: "p" };
        },
    })) as unknown as BridgeOf;

    async function newUser(extra: Partial<typeof user.$inferInsert> = {}) {
        const id = createId();
        await db.insert(user).values({
            id,
            name: "Lifecycle",
            email: `${id}@example.com`,
            ...extra,
        });
        return id;
    }

    /** `referred`: the buyer signed up through a fresh Affiliate's code. */
    async function payment(
        provider = "manual",
        status: "pending" | "paid" = "pending",
        opts: { referred?: boolean } = {}
    ) {
        let affiliateId: string | undefined;
        if (opts.referred) {
            affiliateId = await newUser();
            await db.insert(affiliates).values({
                userId: affiliateId,
                code: newReferralCode(),
            });
        }
        const userId = await newUser(
            affiliateId
                ? { referredById: affiliateId, referredAt: new Date() }
                : {}
        );
        const id = createId();
        await db.insert(payments).values({
            id,
            userId,
            productId: "50k",
            amount: 99,
            currency: "USD",
            provider,
            status,
            brokerId: "loopback",
        });
        return { id, userId, affiliateId };
    }

    /** The Commission side of one payment, as the spec models it. */
    async function commission(paymentId: string, affiliateId: string) {
        const entries = await db
            .select()
            .from(commissionEntries)
            .where(eq(commissionEntries.paymentId, paymentId));
        const main = entries.find((e) => e.kind === "commission");
        const clawbacks = await db
            .select({ id: commissionEntries.id })
            .from(commissionEntries)
            .where(
                and(
                    eq(commissionEntries.paymentId, paymentId),
                    eq(commissionEntries.kind, "clawback"),
                    isNull(commissionEntries.payoutId)
                )
            );
        const paid = await db
            .select({ amount: commissionPayouts.amount })
            .from(commissionPayouts)
            .where(eq(commissionPayouts.affiliateId, affiliateId));
        return {
            status: main?.status ?? "none",
            paid: main ? main.payoutId !== null : false,
            amount: main?.amount,
            clawbacks: clawbacks.length,
            paidOut: paid.reduce((n, p) => n + p.amount, 0),
        };
    }

    async function state(db_: Db, id: string) {
        const [p] = await db_
            .select()
            .from(payments)
            .where(eq(payments.id, id));
        const accounts = p?.tradingAccountId
            ? await db_
                  .select()
                  .from(tradingAccounts)
                  .where(eq(tradingAccounts.id, p.tradingAccountId))
            : [];
        const account = accounts[0] ? tradingAccountFromRow(accounts[0]) : null;
        const owned = p
            ? await db_
                  .select({ id: tradingAccounts.id })
                  .from(tradingAccounts)
                  .where(eq(tradingAccounts.userId, p.userId))
            : [];
        return {
            status: p?.status,
            accounts: owned.length,
            accountFailed: account?.status === "failed",
            account,
        };
    }

    return {
        db,
        firm,
        bridgeOf,
        payment,
        commission,
        state: (id: string) => state(db, id),
        provisions: () => provisions,
        close: () => pool.end(),
    };
}
