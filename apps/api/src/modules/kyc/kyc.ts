import type { FirmConfig, Product } from "@propfirmcore/contracts/firm";
import type {
    KycError,
    KycProvider,
    KycStatus,
} from "@propfirmcore/contracts/kyc";
import type { Exec } from "@propfirmcore/db";
import { user } from "@propfirmcore/db";
import { eq } from "drizzle-orm";
import { err, ok, ResultAsync } from "neverthrow";

export function kycBlocksCash(firm: FirmConfig, verified: boolean): boolean {
    return firm.modules.kyc.enabled && !verified;
}

export function kycBlocksFundedEntry(
    firm: FirmConfig,
    verified: boolean
): boolean {
    return (
        firm.modules.kyc.enabled &&
        firm.modules.kyc.gate === "funded" &&
        !verified
    );
}

export function kycBlocksInstantFunded(
    firm: FirmConfig,
    verified: boolean,
    product: Product
): boolean {
    return (
        kycBlocksFundedEntry(firm, verified) &&
        product.phases[0]?.kind === "funded"
    );
}

export function kycForMe(
    firm: FirmConfig
): FirmConfig["modules"]["kyc"] | null {
    return firm.modules.kyc.enabled ? firm.modules.kyc : null;
}

export interface KycOfUser {
    lastError: KycError | null;
    provider: KycProvider | null;
    status: KycStatus;
}

export async function kycOf(db: Exec, userId: string): Promise<KycOfUser> {
    const rows = await db
        .select({
            status: user.kycStatus,
            provider: user.kycProvider,
            lastError: user.kycLastError,
        })
        .from(user)
        .where(eq(user.id, userId))
        .limit(1);
    const [r] = rows;
    return {
        status: r?.status ?? "none",
        provider: (r?.provider as KycProvider | null) ?? null,
        lastError: r?.lastError ?? null,
    };
}

export async function kycVerifiedOf(
    db: Exec,
    userId: string
): Promise<boolean> {
    return (await kycOf(db, userId)).status === "verified";
}

/** Admin override: any state to verified or none. Clears the session so its late webhooks no-op. */
export function setKycVerified(
    db: Exec,
    userId: string,
    verified: boolean
): ResultAsync<KycStatus, "not_found"> {
    const status: KycStatus = verified ? "verified" : "none";
    return ResultAsync.fromSafePromise(
        db
            .update(user)
            .set({
                kycStatus: status,
                kycProvider: null,
                kycProviderRef: null,
                kycStartedAt: null,
                kycLastError: null,
                kycUpdatedAt: new Date(),
            })
            .where(eq(user.id, userId))
            .returning({ id: user.id })
    ).andThen((rows) => (rows.length > 0 ? ok(status) : err("not_found")));
}
