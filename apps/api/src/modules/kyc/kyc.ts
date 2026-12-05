import type { FirmConfig, Product } from "@propfirmcore/contracts/firm";
import type { Db } from "@propfirmcore/db";
import { user } from "@propfirmcore/db";
import { eq } from "drizzle-orm";
import { err, ok, ResultAsync } from "neverthrow";

type Exec = Db | Parameters<Parameters<Db["transaction"]>[0]>[0];

export function kycBlocksCash(firm: FirmConfig, verified: boolean): boolean {
    return firm.modules.kyc.enabled && !verified;
}

export function kycBlocksFundedEntry(
    firm: FirmConfig,
    verified: boolean,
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
    product: Product,
): boolean {
    return (
        kycBlocksFundedEntry(firm, verified) &&
        product.phases[0]?.kind === "funded"
    );
}

export function kycForMe(firm: FirmConfig): {
    enabled: boolean;
    gate: "payout" | "funded";
} | null {
    return firm.modules.kyc.enabled ? firm.modules.kyc : null;
}

export async function kycVerifiedOf(
    db: Exec,
    userId: string,
): Promise<boolean> {
    const rows = await db
        .select({ kycVerified: user.kycVerified })
        .from(user)
        .where(eq(user.id, userId))
        .limit(1);
    return rows[0]?.kycVerified ?? false;
}

export function setKycVerified(
    db: Exec,
    userId: string,
    verified: boolean,
): ResultAsync<void, "not_found"> {
    return ResultAsync.fromSafePromise(
        db
            .update(user)
            .set({ kycVerified: verified })
            .where(eq(user.id, userId))
            .returning({ id: user.id }),
    ).andThen((rows) => (rows.length > 0 ? ok() : err("not_found")));
}
