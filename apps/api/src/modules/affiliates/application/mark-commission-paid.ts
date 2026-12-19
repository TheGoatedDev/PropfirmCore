import type { FirmConfig } from "@propfirmcore/contracts/firm";
import { toMinor } from "@propfirmcore/contracts/shared";
import type { Db } from "@propfirmcore/db";
import {
    affiliates,
    commissionEntries,
    commissionPayouts,
} from "@propfirmcore/db";
import { event } from "@propfirmcore/telemetry";
import { and, eq, sql } from "drizzle-orm";
import type { Result } from "neverthrow";
import { err, ok, ResultAsync } from "neverthrow";
import { payableEntry } from "@/modules/affiliates/infrastructure/ledger.repo.ts";
import { kycBlocksCash, kycVerifiedOf } from "@/modules/kyc/index.ts";

export type MarkCommissionPaidError =
    | "not_found"
    | "nothing_payable"
    | "kyc_required";

export interface CommissionPayoutDone {
    amount: number;
    createdAt: Date;
    currency: string;
    id: string;
}

/**
 * Staff mark an Affiliate's whole Payable paid (ADR 0032). The Affiliate row
 * lock makes two concurrent calls pay once: the second finds nothing payable.
 */
export function markCommissionPaid(
    db: Db,
    firm: FirmConfig,
    affiliateId: string,
    staffId: string
): ResultAsync<CommissionPayoutDone, MarkCommissionPaidError> {
    event.set({ "app.affiliate.id": affiliateId });
    return new ResultAsync(
        db.transaction(
            async (
                tx
            ): Promise<
                Result<CommissionPayoutDone, MarkCommissionPaidError>
            > => {
                const [aff] = await tx
                    .select({ userId: affiliates.userId })
                    .from(affiliates)
                    .where(eq(affiliates.userId, affiliateId))
                    .for("update")
                    .limit(1);
                if (!aff) {
                    return err("not_found" as const);
                }
                const [sum] = await tx
                    .select({
                        amount: sql<number>`coalesce(sum(${commissionEntries.amount}), 0)`.mapWith(
                            Number
                        ),
                    })
                    .from(commissionEntries)
                    .where(
                        and(
                            eq(commissionEntries.affiliateId, affiliateId),
                            payableEntry
                        )
                    );
                const { currency } = firm.checkout;
                // Compare in minor units: float sums drift.
                const minor = toMinor(sum?.amount ?? 0, currency);
                if (minor <= 0) {
                    return err("nothing_payable" as const);
                }
                if (kycBlocksCash(firm, await kycVerifiedOf(tx, affiliateId))) {
                    return err("kyc_required" as const);
                }
                const [payout] = await tx
                    .insert(commissionPayouts)
                    .values({
                        affiliateId,
                        amount: sum?.amount ?? 0,
                        currency,
                        staffId,
                    })
                    .returning();
                if (!payout) {
                    throw new Error("commission payout insert returned no row");
                }
                await tx
                    .update(commissionEntries)
                    .set({ payoutId: payout.id })
                    .where(
                        and(
                            eq(commissionEntries.affiliateId, affiliateId),
                            payableEntry
                        )
                    );
                event.set({
                    "app.commission_payout.id": payout.id,
                    "app.commission_payout.amount_minor": minor,
                });
                return ok({
                    id: payout.id,
                    amount: payout.amount,
                    currency: payout.currency,
                    createdAt: payout.createdAt,
                });
            }
        )
    );
}
