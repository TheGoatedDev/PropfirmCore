import type { FirmConfig } from "@propfirmcore/contracts/firm";
import { type Db, payouts } from "@propfirmcore/db";
import type { Payout } from "@propfirmcore/domain";
import { eq } from "drizzle-orm";
import { kycBlocksCash, kycVerifiedOf } from "@/modules/kyc/index.ts";
import { log } from "@/shared/logger.ts";
import type { PayoutResult } from "./payout-rules.ts";
import { loadAccount } from "./payouts.repo.ts";

export async function markPayoutPaid(
    db: Db,
    firm: FirmConfig,
    payoutId: string,
): Promise<PayoutResult> {
    const rows = await db
        .select()
        .from(payouts)
        .where(eq(payouts.id, payoutId))
        .limit(1);
    const payout = rows[0];
    if (!payout) return { ok: false, error: "not found" };
    if (payout.status === "paid") {
        const account = await loadAccount(db, payout.tradingAccountId);
        return { ok: true, payout, tradingAccount: account };
    }
    if (payout.status !== "approved")
        return { ok: false, error: "not approved" };
    if (kycBlocksCash(firm, await kycVerifiedOf(db, payout.userId))) {
        return { ok: false, error: "kyc required" };
    }
    const next: Payout = { ...payout, status: "paid" };
    await db
        .update(payouts)
        .set({ status: "paid" })
        .where(eq(payouts.id, payoutId));
    const account = await loadAccount(db, payout.tradingAccountId);
    log.info({
        payoutId,
        tradingAccountId: payout.tradingAccountId,
        amount: payout.amount,
        status: "paid",
    });
    return { ok: true, payout: next, tradingAccount: account };
}
