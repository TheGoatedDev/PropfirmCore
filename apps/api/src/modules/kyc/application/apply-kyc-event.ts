import type { KycProvider, KycStatus } from "@propfirmcore/contracts/kyc";
import type { Db } from "@propfirmcore/db";
import { user } from "@propfirmcore/db";
import { event } from "@propfirmcore/telemetry";
import { eq } from "drizzle-orm";
import type { KycEvent } from "@/modules/kyc/domain/kyc.port.ts";
import { nextKycStatus } from "@/modules/kyc/domain/kyc-transition.ts";

export type KycIgnored =
    | "unknown_user"
    | "stale_ref"
    | "older_than_start"
    | "older_than_last"
    | "final_state";

export type KycApplied =
    | { applied: true; status: KycStatus }
    | { applied: false; ignored: KycIgnored };

/**
 * Apply a verified provider event under a row lock. Only the User's current
 * session moves them: late retries, overridden sessions and events from
 * before the latest start are ignored, so replays are no-ops.
 */
export async function applyKycEvent(
    db: Db,
    provider: KycProvider,
    ev: KycEvent
): Promise<KycApplied> {
    event.set({
        "app.kyc.provider": provider,
        "app.kyc.event_type": ev.type,
        "app.target_user.id": ev.userId,
        ...(ev.providerCode
            ? { "app.kyc.provider_code": ev.providerCode }
            : {}),
    });
    const outcome = await db.transaction(async (tx): Promise<KycApplied> => {
        const [row] = await tx
            .select({
                status: user.kycStatus,
                provider: user.kycProvider,
                ref: user.kycProviderRef,
                startedAt: user.kycStartedAt,
                updatedAt: user.kycUpdatedAt,
            })
            .from(user)
            .where(eq(user.id, ev.userId))
            .for("update");
        if (!row) {
            return { applied: false, ignored: "unknown_user" };
        }
        if (
            row.provider !== provider ||
            row.ref === null ||
            !ev.refs.includes(row.ref)
        ) {
            return { applied: false, ignored: "stale_ref" };
        }
        if (row.startedAt && ev.occurredAt < row.startedAt) {
            return { applied: false, ignored: "older_than_start" };
        }
        // Retries arrive out of order; an earlier event must not undo a later one.
        if (row.updatedAt && ev.occurredAt < row.updatedAt) {
            return { applied: false, ignored: "older_than_last" };
        }
        const next = nextKycStatus(row.status, ev.status, ev.reopens);
        if (!next) {
            return { applied: false, ignored: "final_state" };
        }
        // An ended session (canceled, expired): the next start opens a new one.
        const ended = next === "none";
        await tx
            .update(user)
            .set({
                kycStatus: next,
                kycLastError:
                    next === "requires_input" || next === "rejected"
                        ? ev.error
                        : null,
                kycProvider: ended ? null : provider,
                kycProviderRef: ended ? null : ev.ref,
                kycUpdatedAt: ev.occurredAt,
            })
            .where(eq(user.id, ev.userId));
        return { applied: true, status: next };
    });
    event.set(
        outcome.applied
            ? { "app.kyc.status": outcome.status }
            : { "app.kyc.event_ignored": outcome.ignored }
    );
    return outcome;
}
