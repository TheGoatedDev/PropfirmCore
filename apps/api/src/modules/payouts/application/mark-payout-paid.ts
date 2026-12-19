import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type { Payout } from "@propfirmcore/contracts/payouts";
import type { Db } from "@propfirmcore/db";
import { payouts } from "@propfirmcore/db";
import { event } from "@propfirmcore/telemetry";
import { eq } from "drizzle-orm";
import { err, ok, ResultAsync } from "neverthrow";
import { kycBlocksCash, kycVerifiedOf } from "@/modules/kyc/index.ts";
import type {
    PayoutDone,
    PayoutError,
} from "@/modules/payouts/domain/payout-rules.ts";
import { loadAccount } from "@/modules/payouts/infrastructure/payouts.repo.ts";

export function markPayoutPaid(
    db: Db,
    firm: FirmConfig,
    payoutId: string
): ResultAsync<PayoutDone, PayoutError> {
    return new ResultAsync(
        (async () => {
            const rows = await db
                .select()
                .from(payouts)
                .where(eq(payouts.id, payoutId))
                .limit(1);
            const payout = rows[0];
            if (!payout) {
                return err("not_found" as const);
            }
            if (payout.status === "paid") {
                const account = await loadAccount(db, payout.tradingAccountId);
                return ok({ payout, tradingAccount: account });
            }
            if (payout.status !== "approved") {
                return err("not_approved" as const);
            }
            if (kycBlocksCash(firm, await kycVerifiedOf(db, payout.userId))) {
                return err("kyc_required" as const);
            }
            const next: Payout = { ...payout, status: "paid" };
            await db
                .update(payouts)
                .set({ status: "paid" })
                .where(eq(payouts.id, payoutId));
            const account = await loadAccount(db, payout.tradingAccountId);
            event.set({
                "app.payout.id": payoutId,
                "app.trading_account.id": payout.tradingAccountId,
                "app.payout.status": "paid",
            });
            return ok({ payout: next, tradingAccount: account });
        })()
    );
}
