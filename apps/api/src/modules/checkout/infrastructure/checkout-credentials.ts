import type {
    CheckoutCredentialsView,
    CredentialProvider,
} from "@propfirmcore/contracts/checkout";
import { credentialProviders } from "@propfirmcore/contracts/checkout";
import type { StripeCredentials } from "@propfirmcore/contracts/firm";
import type { Db, Exec } from "@propfirmcore/db";
import { checkoutCredentials } from "@propfirmcore/db";
import { eq, sql } from "drizzle-orm";

/** provider -> keys. Process-wide; reloaded on `firm_config` NOTIFY. */
export const checkoutSecrets = new Map<string, StripeCredentials>();

export async function loadCheckoutSecrets(
    db: Db,
    into = checkoutSecrets
): Promise<void> {
    const rows = await db.select().from(checkoutCredentials);
    into.clear();
    for (const r of rows) {
        into.set(r.provider, {
            secretKey: r.secretKey,
            webhookSecret: r.webhookSecret,
        });
    }
}

/** Store a provider's keys and tell every process to reload. */
export async function putCheckoutCredentials(
    tx: Exec,
    provider: CredentialProvider,
    keys: StripeCredentials
): Promise<void> {
    await tx
        .insert(checkoutCredentials)
        .values({ provider, ...keys })
        .onConflictDoUpdate({
            target: checkoutCredentials.provider,
            set: { ...keys, updatedAt: new Date() },
        });
    await tx.execute(sql`notify firm_config`);
}

export async function hasCheckoutCredentials(
    tx: Exec,
    provider: string
): Promise<boolean> {
    const rows = await tx
        .select({ provider: checkoutCredentials.provider })
        .from(checkoutCredentials)
        .where(eq(checkoutCredentials.provider, provider))
        .limit(1);
    return rows.length > 0;
}

/** Providers that need keys need them before the Firm can switch to them. */
export function needsCredentials(provider: string): boolean {
    return (credentialProviders as readonly string[]).includes(provider);
}

function modeOf(secretKey: string): "live" | "test" {
    return secretKey.includes("_live_") ? "live" : "test";
}

export function credentialsView(
    secrets = checkoutSecrets
): CheckoutCredentialsView[] {
    return credentialProviders.map((provider) => {
        const keys = secrets.get(provider);
        return {
            provider,
            set: Boolean(keys),
            mode: keys ? modeOf(keys.secretKey) : null,
            secretKeyLast4: keys ? keys.secretKey.slice(-4) : null,
        };
    });
}
