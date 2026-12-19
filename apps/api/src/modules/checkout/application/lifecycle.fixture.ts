import { createId } from "@paralleldrive/cuid2";
import type { Db } from "@propfirmcore/db";
import {
    createDb,
    payments,
    tradingAccountFromRow,
    tradingAccounts,
    user,
} from "@propfirmcore/db";
import { eq } from "drizzle-orm";
import { inject } from "vitest";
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

    async function payment(
        provider = "manual",
        status: "pending" | "paid" = "pending"
    ) {
        const userId = createId();
        await db.insert(user).values({
            id: userId,
            name: "Lifecycle",
            email: `${userId}@example.com`,
        });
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
        return { id, userId };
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
        state: (id: string) => state(db, id),
        provisions: () => provisions,
        close: () => pool.end(),
    };
}
