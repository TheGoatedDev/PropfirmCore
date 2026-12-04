import { createId } from "@paralleldrive/cuid2";
import type { FirmConfig } from "@propfirmcore/contracts/firm";
import {
    type Db,
    payments,
    tradingAccountFromRow,
    tradingAccounts,
    tradingAccountToRow,
} from "@propfirmcore/db";
import { openTradingAccount } from "@propfirmcore/domain";
import { eq } from "drizzle-orm";
import { DateTime } from "luxon";
import { getBridge } from "@/modules/brokers/index.ts";
import { kycBlocksInstantFunded, kycVerifiedOf } from "@/modules/kyc/index.ts";
import { log } from "@/shared/logger.ts";

export async function completePayment(
    db: Db,
    firm: FirmConfig,
    paymentId: string,
) {
    const rows = await db
        .select()
        .from(payments)
        .where(eq(payments.id, paymentId))
        .limit(1);
    const payment = rows[0];
    if (!payment) return { ok: false as const, error: "not found" };
    if (payment.status === "paid" && payment.tradingAccountId) {
        const acc = await db
            .select()
            .from(tradingAccounts)
            .where(eq(tradingAccounts.id, payment.tradingAccountId))
            .limit(1);
        return {
            ok: true as const,
            payment,
            tradingAccount: acc[0] ? tradingAccountFromRow(acc[0]) : null,
        };
    }
    if (payment.status !== "pending") {
        return { ok: false as const, error: "not pending" };
    }
    const product = firm.products.find((p) => p.id === payment.productId);
    if (!product) return { ok: false as const, error: "unknown product" };
    if (
        kycBlocksInstantFunded(
            firm,
            await kycVerifiedOf(db, payment.userId),
            product,
        )
    ) {
        return { ok: false as const, error: "kyc required" };
    }
    const now = DateTime.utc().toISO();
    if (!now) throw new Error("bad now");
    const bridge = getBridge(firm, payment.brokerId);
    if (!bridge) return { ok: false as const, error: "unknown bridge" };
    const account = openTradingAccount(
        createId(),
        product,
        firm.dailyClose,
        now,
        payment.userId,
        payment.brokerId,
    );
    let creds: { login: string; password: string };
    try {
        creds = await bridge.provision(account, account.startBalance);
    } catch (err) {
        log.error({ err, paymentId, brokerId: payment.brokerId });
        return { ok: false as const, error: "bridge failed" };
    }
    const opened = {
        ...account,
        brokerLogin: creds.login,
        brokerPassword: creds.password,
    };
    await db.transaction(async (tx) => {
        await tx.insert(tradingAccounts).values(tradingAccountToRow(opened));
        await tx
            .update(payments)
            .set({ status: "paid", tradingAccountId: opened.id })
            .where(eq(payments.id, paymentId));
    });
    log.info({
        paymentId,
        tradingAccountId: opened.id,
        userId: payment.userId,
        productId: payment.productId,
    });
    return {
        ok: true as const,
        payment: {
            ...payment,
            status: "paid" as const,
            tradingAccountId: opened.id,
        },
        tradingAccount: opened,
    };
}
