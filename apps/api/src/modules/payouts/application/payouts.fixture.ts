import { createId } from "@paralleldrive/cuid2";
import type { TradingAccount } from "@propfirmcore/contracts/trading-accounts";
import {
    createDb,
    payments,
    payouts,
    tradingAccountFromRow,
    tradingAccounts,
    tradingAccountToRow,
    user,
} from "@propfirmcore/db";
import { applyPayout, openTradingAccount } from "@propfirmcore/domain";
import { eq } from "drizzle-orm";
import { inject } from "vitest";
import type { Bridge, BridgeOf } from "@/modules/brokers/index.ts";
import { defaultFirmPath, loadFirmFromPath } from "@/modules/firm/index.ts";

export interface BridgeCall {
    accountId: string;
    amount?: number;
    key?: string;
    op: "withdraw" | "deposit" | "freeze" | "unfreeze";
}

/** Service-level payout tests: the shared int DB, the example firm, a recording bridge. */
export function payoutsFixture() {
    const { db, pool } = createDb(inject("databaseUrl"));
    const firm = loadFirmFromPath(defaultFirmPath());
    const calls: BridgeCall[] = [];
    // Per-op delay in ms, so a test can hold a row lock across a bridge call.
    const delay: Partial<Record<BridgeCall["op"], number>> = {};
    // Ops whose next call lands at the broker, then fails: a timeout after the broker acted.
    const landThenFail = new Set<BridgeCall["op"]>();
    const wait = async (op: BridgeCall["op"]) => {
        await new Promise((r) => setTimeout(r, delay[op] ?? 0));
        if (landThenFail.delete(op)) {
            throw new Error(
                `bridge ${op} timed out after the broker applied it`
            );
        }
    };
    const bridge: Bridge = {
        closePosition: async () => undefined,
        provision: async () => ({ login: "l", password: "p" }),
        withdraw: async (account, amount, key) => {
            calls.push({ op: "withdraw", accountId: account.id, amount, key });
            await wait("withdraw");
            return applyPayout(account, amount);
        },
        deposit: async (account, amount, key) => {
            calls.push({ op: "deposit", accountId: account.id, amount, key });
            await wait("deposit");
            return applyPayout(account, -amount);
        },
        freeze: async (account) => {
            calls.push({ op: "freeze", accountId: account.id });
            await wait("freeze");
        },
        unfreeze: async (account) => {
            calls.push({ op: "unfreeze", accountId: account.id });
            await wait("unfreeze");
        },
    };
    const bridgeOf: BridgeOf = () => bridge;

    /** A trader on the funded phase of `productId` with `profit` above start balance. */
    async function funded(productId = "50k", profit = 5000) {
        const product = firm.products.find((p) => p.id === productId);
        if (!product) {
            throw new Error(`no product ${productId}`);
        }
        const userId = createId();
        await db.insert(user).values({
            id: userId,
            name: "Payout",
            email: `${userId}@example.com`,
        });
        const opened = openTradingAccount(
            createId(),
            product,
            firm.dailyClose,
            new Date().toISOString(),
            userId,
            "loopback"
        );
        const phaseIndex = product.phases.findIndex((p) => p.kind === "funded");
        const start = product.phases[phaseIndex]?.balance ?? 0;
        const account: TradingAccount = {
            ...opened,
            phaseIndex,
            startBalance: start,
            equity: start + profit,
            balance: start + profit,
            peakEquity: start + profit,
            dailyStartEquity: start + profit,
        };
        await db.insert(tradingAccounts).values(tradingAccountToRow(account));
        const paymentId = createId();
        await db.insert(payments).values({
            id: paymentId,
            userId,
            productId,
            amount: 99,
            currency: "USD",
            provider: "manual",
            status: "paid",
            brokerId: "loopback",
            tradingAccountId: account.id,
        });
        return { userId, account, paymentId };
    }

    async function payout(id: string) {
        const [row] = await db.select().from(payouts).where(eq(payouts.id, id));
        return row;
    }

    async function accountRow(id: string) {
        const [row] = await db
            .select()
            .from(tradingAccounts)
            .where(eq(tradingAccounts.id, id));
        return row ? tradingAccountFromRow(row) : null;
    }

    return {
        db,
        firm,
        bridgeOf,
        calls,
        delay,
        landThenFail,
        funded,
        payout,
        accountRow,
        close: () => pool.end(),
    };
}
