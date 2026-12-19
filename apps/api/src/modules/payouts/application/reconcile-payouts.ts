import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type { Db } from "@propfirmcore/db";
import { payouts } from "@propfirmcore/db";
import { event } from "@propfirmcore/telemetry";
import { and, eq, lt } from "drizzle-orm";
import { applyRailReport } from "@/modules/payouts/application/apply-rail-event.ts";
import { attemptKey } from "@/modules/payouts/domain/payout-rail.port.ts";
import { railSecret } from "@/modules/payouts/infrastructure/rail-credentials.ts";
import { adapterOf } from "@/modules/payouts/infrastructure/rails/index.ts";
import type { DataKey } from "@/shared/data-key.ts";

const hour = 3_600_000;
/** A rail gets this long to call back before we ask it. */
export const pollAfterMs = hour;
/** Still sending after this long: an admin should look. */
export const flagAfterMs = 72 * hour;

/**
 * Asks each rail about payouts sending for over an hour, and applies the
 * answer as a report (once per outcome per attempt). A payout with no
 * answer after 72 hours is flagged. Never sends.
 */
export async function reconcilePayouts(
    db: Db,
    firm: FirmConfig,
    dataKey: DataKey | null,
    now = new Date()
) {
    const stale = await db
        .select()
        .from(payouts)
        .where(
            and(
                eq(payouts.status, "sending"),
                lt(payouts.sendingSince, new Date(now.getTime() - pollAfterMs))
            )
        )
        .limit(200);
    let settled = 0;
    let flagged = 0;
    for (const p of stale) {
        const adapter = adapterOf(p.rail ?? "");
        const secret = adapter
            ? // biome-ignore lint/performance/noAwaitInLoops: one rail call at a time
              await railSecret(db, dataKey, adapter.id)
            : null;
        const key = attemptKey(p.id, p.attempt);
        const answer =
            adapter && secret
                ? await adapter.status({
                      firm,
                      key,
                      ref: p.providerRef,
                      secret,
                  })
                : null;
        if (answer?.isOk() && answer.value !== "pending") {
            await applyRailReport(db, {
                eventId: `poll:${key}:${answer.value}`,
                key,
                outcome: answer.value,
            });
            settled += 1;
            continue;
        }
        const since = p.sendingSince?.getTime() ?? now.getTime();
        if (!p.needsAttention && now.getTime() - since > flagAfterMs) {
            await db
                .update(payouts)
                .set({ needsAttention: true })
                .where(
                    and(eq(payouts.id, p.id), eq(payouts.attempt, p.attempt))
                );
            flagged += 1;
        }
    }
    event.set({
        "app.payout_rail.polled": stale.length,
        "app.payout_rail.settled": settled,
        "app.payout_rail.flagged": flagged,
    });
    return { polled: stale.length, settled, flagged };
}
