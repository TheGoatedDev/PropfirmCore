import type { Payout } from "@propfirmcore/contracts/payouts";
import type { Db } from "@propfirmcore/db";
import { payoutRailEvents, payouts } from "@propfirmcore/db";
import { event } from "@propfirmcore/telemetry";
import { eq } from "drizzle-orm";
import type { RailOutcome } from "@/modules/payouts/domain/payout-rail.port.ts";
import {
    parseAttemptKey,
    railTransition,
} from "@/modules/payouts/domain/payout-rail.port.ts";
import { lockPayout } from "@/modules/payouts/infrastructure/payouts.repo.ts";

/**
 * Applies one rail report (callback, status poll or a refused send) under
 * the payout row lock. Each event id applies once; a report for any attempt
 * but the current one of a sending payout changes nothing (payouts.qnt).
 * Returns the payout after, or null for a key this deployment does not hold.
 */
export async function applyRailReport(
    db: Db,
    report: { eventId: string; key: string; outcome: RailOutcome; ref?: string }
): Promise<Payout | null> {
    const parsed = parseAttemptKey(report.key);
    if (!parsed) {
        return null;
    }
    event.set({
        "app.payout.id": parsed.payoutId,
        "app.payout.attempt": parsed.attempt,
        "app.payout_rail.event_type": report.outcome,
    });
    return await db.transaction(async (tx) => {
        const payout = await lockPayout(tx, parsed.payoutId);
        if (!payout) {
            return null;
        }
        const fresh = await tx
            .insert(payoutRailEvents)
            .values({
                eventId: report.eventId,
                payoutId: payout.id,
                attempt: parsed.attempt,
                outcome: report.outcome,
            })
            .onConflictDoNothing()
            .returning({ eventId: payoutRailEvents.eventId });
        event.set({ "app.payout_rail.event_duplicate": fresh.length === 0 });
        const target = fresh.length
            ? railTransition(payout, {
                  attempt: parsed.attempt,
                  outcome: report.outcome,
              })
            : null;
        if (!target) {
            return payout;
        }
        const next: Payout = {
            ...payout,
            status: target,
            providerRef: report.ref ?? payout.providerRef,
            sendingSince: null,
            needsAttention: false,
        };
        await tx
            .update(payouts)
            .set({
                status: next.status,
                providerRef: next.providerRef,
                sendingSince: null,
                needsAttention: false,
            })
            .where(eq(payouts.id, payout.id));
        event.set({ "app.payout.status": target });
        return next;
    });
}
