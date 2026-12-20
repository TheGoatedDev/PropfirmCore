import type {
    KycCredentialProvider,
    KycCredentialsView,
    KycKeys,
} from "@propfirmcore/contracts/kyc";
import {
    kycCredentialProviders,
    kycKeysSchemas,
} from "@propfirmcore/contracts/kyc";
import type { Db, Exec } from "@propfirmcore/db";
import { kycCredentials } from "@propfirmcore/db";
import { eq, sql } from "drizzle-orm";
import { log } from "@/shared/logger.ts";

type Secrets = Map<KycCredentialProvider, KycKeys[KycCredentialProvider]>;

/** provider -> keys. Process-wide; reloaded on `firm_config` NOTIFY. */
export const kycSecrets: Secrets = new Map();

export function kycKeysOf<P extends KycCredentialProvider>(
    provider: P,
    secrets: Secrets = kycSecrets
): KycKeys[P] | undefined {
    return secrets.get(provider) as KycKeys[P] | undefined;
}

function isCredentialProvider(p: string): p is KycCredentialProvider {
    return (kycCredentialProviders as readonly string[]).includes(p);
}

export async function loadKycSecrets(
    db: Db,
    into: Secrets = kycSecrets
): Promise<void> {
    const rows = await db.select().from(kycCredentials);
    into.clear();
    for (const r of rows) {
        if (!isCredentialProvider(r.provider)) {
            continue;
        }
        const keys = kycKeysSchemas[r.provider].safeParse(r.keys);
        if (keys.success) {
            into.set(r.provider, keys.data);
        } else {
            // Never log the keys themselves.
            log.error({ provider: r.provider }, "stored KYC keys are invalid");
        }
    }
}

/** Store a provider's keys and tell every process to reload. */
export async function putKycCredentials<P extends KycCredentialProvider>(
    tx: Exec,
    provider: P,
    keys: KycKeys[P]
): Promise<void> {
    await tx
        .insert(kycCredentials)
        .values({ provider, keys })
        .onConflictDoUpdate({
            target: kycCredentials.provider,
            set: { keys, updatedAt: new Date() },
        });
    await tx.execute(sql`notify firm_config`);
}

export async function hasKycCredentials(
    tx: Exec,
    provider: string
): Promise<boolean> {
    const rows = await tx
        .select({ provider: kycCredentials.provider })
        .from(kycCredentials)
        .where(eq(kycCredentials.provider, provider))
        .limit(1);
    return rows.length > 0;
}

/** The key whose prefix tells test from live, and whose last 4 an Admin sees. */
function mainKey(
    provider: KycCredentialProvider,
    secrets: Secrets
): string | null {
    const k = secrets.get(provider);
    if (!k) {
        return null;
    }
    if ("appToken" in k) {
        return k.appToken;
    }
    if ("apiKey" in k) {
        return k.apiKey;
    }
    return "secretKey" in k ? k.secretKey : null;
}

function modeOf(
    provider: KycCredentialProvider,
    key: string
): "test" | "live" | null {
    if (provider === "stripe") {
        return key.includes("_live_") ? "live" : "test";
    }
    // Sumsub app tokens start with sbx: (sandbox) or prd: (production).
    if (provider === "sumsub" && key.startsWith("sbx:")) {
        return "test";
    }
    if (provider === "sumsub" && key.startsWith("prd:")) {
        return "live";
    }
    return null;
}

export function kycCredentialsView(
    secrets: Secrets = kycSecrets
): KycCredentialsView[] {
    return kycCredentialProviders.map((provider) => {
        const key = mainKey(provider, secrets);
        return {
            provider,
            set: secrets.has(provider),
            mode: key ? modeOf(provider, key) : null,
            keyLast4: key ? key.slice(-4) : null,
        };
    });
}
