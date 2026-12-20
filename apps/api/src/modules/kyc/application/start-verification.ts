import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type { Db } from "@propfirmcore/db";
import { user } from "@propfirmcore/db";
import { event } from "@propfirmcore/telemetry";
import { eq } from "drizzle-orm";
import { err, ok, ResultAsync } from "neverthrow";
import type { KycAdapter } from "@/modules/kyc/domain/kyc.port.ts";
import { getKycAdapter } from "@/modules/kyc/infrastructure/kyc-adapters.ts";
import { kycReturnUrl } from "@/modules/kyc/infrastructure/kyc-settings.ts";
import { log } from "@/shared/logger.ts";

export type StartKycError =
    | "kyc_off"
    | "kyc_manual"
    | "kyc_done"
    | "kyc_rejected"
    | "kyc_pending"
    | "kyc_unavailable"
    | "not_found";

const blocked = {
    verified: "kyc_done",
    rejected: "kyc_rejected",
    pending: "kyc_pending",
} as const;

/** Open (or resume) a hosted check for the User; returns its single-use url. */
export function startVerification(
    db: Db,
    firm: FirmConfig,
    userId: string,
    adapterOf: (p: string) => KycAdapter | undefined = getKycAdapter
): ResultAsync<{ url: string }, StartKycError> {
    return new ResultAsync(
        (async () => {
            const { enabled, provider } = firm.modules.kyc;
            event.set({ "app.kyc.provider": provider });
            if (!enabled) {
                return err("kyc_off" as const);
            }
            const adapter = adapterOf(provider);
            if (!adapter) {
                return err("kyc_manual" as const);
            }
            // The row lock makes a second click wait, then resume this session.
            return await db.transaction(async (tx) => {
                const [row] = await tx
                    .select({
                        status: user.kycStatus,
                        provider: user.kycProvider,
                        ref: user.kycProviderRef,
                    })
                    .from(user)
                    .where(eq(user.id, userId))
                    .for("update")
                    .limit(1);
                if (!row) {
                    return err("not_found" as const);
                }
                event.set({ "app.kyc.status": row.status });
                if (row.status in blocked) {
                    return err(blocked[row.status as keyof typeof blocked]);
                }
                let session: Awaited<ReturnType<KycAdapter["start"]>>;
                try {
                    session = await adapter.start({
                        userId,
                        resumeRef: row.provider === provider ? row.ref : null,
                        returnUrl: kycReturnUrl(),
                    });
                } catch (e) {
                    log.error(
                        { err: e, provider },
                        "KYC provider could not start a check"
                    );
                    return err("kyc_unavailable" as const);
                }
                const now = new Date();
                await tx
                    .update(user)
                    .set({
                        kycProvider: provider,
                        kycProviderRef: session.ref,
                        kycStartedAt: now,
                        kycUpdatedAt: now,
                    })
                    .where(eq(user.id, userId));
                return ok({ url: session.url });
            });
        })()
    );
}
