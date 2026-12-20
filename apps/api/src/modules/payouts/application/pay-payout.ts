import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type {
    DestinationDetails,
    Payout,
} from "@propfirmcore/contracts/payouts";
import type { Db } from "@propfirmcore/db";
import { payoutDestinationCopies, payouts } from "@propfirmcore/db";
import { event } from "@propfirmcore/telemetry";
import { and, eq } from "drizzle-orm";
import type { Result } from "neverthrow";
import { err, ok, ResultAsync } from "neverthrow";
import { kycBlocksCash, kycVerifiedOf } from "@/modules/kyc/index.ts";
import { applyRailReport } from "@/modules/payouts/application/apply-rail-event.ts";
import { attemptKey } from "@/modules/payouts/domain/payout-rail.port.ts";
import type {
    PayoutDone,
    PayoutError,
} from "@/modules/payouts/domain/payout-rules.ts";
import {
    loadAccount,
    lockPayout,
} from "@/modules/payouts/infrastructure/payouts.repo.ts";
import { railSecret } from "@/modules/payouts/infrastructure/rail-credentials.ts";
import {
    adapterOf,
    railFor,
} from "@/modules/payouts/infrastructure/rails/index.ts";
import type { DataKey } from "@/shared/data-key.ts";

type Started =
    | { kind: "done"; payout: Payout }
    | {
          kind: "send";
          payout: Payout;
          details: DestinationDetails;
          destinationRef: string | null;
          secret: Record<string, string>;
      };

/** Approved → paid (by hand) or → sending (rail), under the payout lock. */
async function startIn(
    db: Db,
    firm: FirmConfig,
    dataKey: DataKey | null,
    payoutId: string
): Promise<Result<Started, PayoutError>> {
    return await db.transaction(async (tx) => {
        const payout = await lockPayout(tx, payoutId);
        if (!payout) {
            return err("not_found" as const);
        }
        if (payout.status === "paid" || payout.status === "sending") {
            return ok({ kind: "done" as const, payout });
        }
        if (payout.status !== "approved") {
            return err("not_approved" as const);
        }
        if (kycBlocksCash(firm, await kycVerifiedOf(tx, payout.userId))) {
            return err("kyc_required" as const);
        }
        const [copy] = await tx
            .select()
            .from(payoutDestinationCopies)
            .where(eq(payoutDestinationCopies.payoutId, payoutId))
            .limit(1);
        const rail = copy ? railFor(firm, copy.kind) : undefined;
        if (!(copy && rail)) {
            const next: Payout = { ...payout, status: "paid" };
            await tx
                .update(payouts)
                .set({ status: "paid" })
                .where(eq(payouts.id, payoutId));
            event.set({ "app.payout.status": "paid" });
            return ok({ kind: "done" as const, payout: next });
        }
        event.set({ "app.payout.rail": rail });
        const secret = adapterOf(rail)
            ? await railSecret(tx, dataKey, rail)
            : null;
        if (!(secret && dataKey)) {
            return err("rail_not_ready" as const);
        }
        const next: Payout = {
            ...payout,
            status: "sending",
            rail,
            attempt: payout.attempt + 1,
            sendingSince: new Date(),
            needsAttention: false,
        };
        await tx
            .update(payouts)
            .set({
                status: next.status,
                rail,
                attempt: next.attempt,
                sendingSince: next.sendingSince,
                needsAttention: false,
            })
            .where(eq(payouts.id, payoutId));
        event.set({
            "app.payout.status": "sending",
            "app.payout.attempt": next.attempt,
        });
        return ok({
            kind: "send" as const,
            payout: next,
            details: JSON.parse(
                dataKey.decrypt(copy.details)
            ) as DestinationDetails,
            destinationRef: copy.providerRef,
            secret,
        });
    });
}

/** Calls the rail for a payout now sending; stores what it returns. */
async function send(
    db: Db,
    firm: FirmConfig,
    s: Extract<Started, { kind: "send" }>
): Promise<Result<Payout, PayoutError>> {
    let { payout } = s;
    const key = attemptKey(payout.id, payout.attempt);
    const adapter = adapterOf(payout.rail ?? "");
    if (!adapter) {
        return ok(payout);
    }
    const sent = await adapter.send({
        firm,
        key,
        payoutId: payout.id,
        attempt: payout.attempt,
        amount: payout.amount,
        currency: payout.currency,
        destination: s.details,
        destinationRef: s.destinationRef,
        secret: s.secret,
    });
    if (sent.isErr()) {
        event.set({ "app.payout.send_error": sent.error.kind });
        if (sent.error.kind === "unknown") {
            return ok(payout);
        }
        payout =
            (await applyRailReport(db, {
                eventId: `refused:${key}`,
                key,
                outcome: "failed",
            })) ?? payout;
        return err({
            code: "rail_refused",
            detail: `The rail refused the payout: ${sent.error.detail}`,
        });
    }
    const { destinationRef, ref } = sent.value;
    if (destinationRef) {
        // The next attempt reuses the recipient send created.
        await db
            .update(payoutDestinationCopies)
            .set({ providerRef: destinationRef })
            .where(eq(payoutDestinationCopies.payoutId, payout.id));
    }
    if (ref) {
        payout = { ...payout, providerRef: ref };
        await db
            .update(payouts)
            .set({ providerRef: ref })
            .where(
                and(
                    eq(payouts.id, payout.id),
                    eq(payouts.attempt, payout.attempt)
                )
            );
        event.set({ "app.payout.provider_ref": ref });
    }
    return ok(payout);
}

/**
 * Pay: a payout with no rail for its destination is marked paid (cash sent
 * by hand). Otherwise it moves to sending first, then the rail is called, so
 * a crash mid-call leaves a sending payout for reconcile, never a second send.
 */
export function payPayout(
    db: Db,
    firm: FirmConfig,
    dataKey: DataKey | null,
    payoutId: string
): ResultAsync<PayoutDone, PayoutError> {
    return new ResultAsync(
        (async (): Promise<Result<PayoutDone, PayoutError>> => {
            const started = await startIn(db, firm, dataKey, payoutId);
            if (started.isErr()) {
                return err(started.error);
            }
            const sent =
                started.value.kind === "send"
                    ? await send(db, firm, started.value)
                    : ok(started.value.payout);
            if (sent.isErr()) {
                return err(sent.error);
            }
            const payout = sent.value;
            return ok({
                payout,
                tradingAccount: await loadAccount(db, payout.tradingAccountId),
            });
        })()
    );
}
