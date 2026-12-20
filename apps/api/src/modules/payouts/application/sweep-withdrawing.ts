import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type { Db } from "@propfirmcore/db";
import { payouts } from "@propfirmcore/db";
import { event } from "@propfirmcore/telemetry";
import { eq } from "drizzle-orm";
import type { BridgeOf } from "@/modules/brokers/index.ts";
import { finishIn } from "./approve-payout.ts";

/**
 * Finish payouts left `withdrawing` by a crash or a lost commit. A payout an
 * approve still holds is skipped. Returns how many were finished.
 */
export async function sweepWithdrawing(
    db: Db,
    firm: FirmConfig,
    bridgeOf: BridgeOf
): Promise<number> {
    const stuck = await db
        .select({ id: payouts.id })
        .from(payouts)
        .where(eq(payouts.status, "withdrawing"));
    let finished = 0;
    for (const { id } of stuck) {
        // One payout's broker failure must not stop the rest.
        // biome-ignore lint/performance/noAwaitInLoops: one broker call at a time on purpose
        const done = await db.transaction((tx) =>
            finishIn(tx, firm, bridgeOf, id, true)
        );
        if (done.isOk() && done.value) {
            finished += 1;
        }
    }
    event.set({ "app.payout.stuck": stuck.length - finished });
    return finished;
}
