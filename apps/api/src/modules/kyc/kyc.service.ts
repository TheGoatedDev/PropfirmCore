import type {
    KycCredentialProvider,
    KycKeys,
    KycProvider,
} from "@propfirmcore/contracts/kyc";
import { event } from "@propfirmcore/telemetry";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import type { Infra } from "@/container.ts";
import { applyKycEvent } from "./application/apply-kyc-event.ts";
import { startVerification } from "./application/start-verification.ts";
import { getKycAdapter } from "./infrastructure/kyc-adapters.ts";
import {
    kycCredentialsView,
    loadKycSecrets,
    putKycCredentials,
} from "./infrastructure/kyc-credentials.ts";
import { setKycVerified } from "./kyc.ts";

export function makeKyc({ db, firm }: Pick<Infra, "db" | "firm">) {
    return {
        setVerified: (userId: string, verified: boolean) => {
            event.set({
                "app.target_user.id": userId,
                "app.kyc.status": verified ? "verified" : "none",
            });
            return setKycVerified(db, userId, verified);
        },
        start: (userId: string) => startVerification(db, firm, userId),
        /** A provider's signed webhook; unknown or unsigned events change nothing. */
        webhook(provider: string, headers: Headers, body: string) {
            const adapter = getKycAdapter(provider);
            if (!adapter) {
                return errAsync("not_found" as const);
            }
            return adapter
                .parseWebhook(headers, body)
                .andThen((ev) =>
                    ev
                        ? ResultAsync.fromSafePromise(
                              applyKycEvent(db, provider as KycProvider, ev)
                          )
                        : okAsync(null)
                );
        },
        credentials: () => kycCredentialsView(),
        /** This process uses the new keys at once; others on the NOTIFY. */
        async setCredentials<P extends KycCredentialProvider>(
            provider: P,
            keys: KycKeys[P]
        ) {
            event.set({ "app.kyc.provider": provider });
            await putKycCredentials(db, provider, keys);
            await loadKycSecrets(db);
            return kycCredentialsView();
        },
    };
}

export type Kyc = ReturnType<typeof makeKyc>;
