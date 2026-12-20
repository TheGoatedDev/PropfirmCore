import type { PayoutRail } from "@propfirmcore/contracts/payouts";
import type { Exec } from "@propfirmcore/db";
import { payoutRailCredentials } from "@propfirmcore/db";
import { eq } from "drizzle-orm";
import type { DataKey } from "@/shared/data-key.ts";

/** The rail's secret, decrypted; null when unset or no data key. */
export async function railSecret(
    db: Exec,
    dataKey: DataKey | null,
    rail: string
): Promise<Record<string, string> | null> {
    if (!dataKey) {
        return null;
    }
    const rows = await db
        .select({ secret: payoutRailCredentials.secret })
        .from(payoutRailCredentials)
        .where(eq(payoutRailCredentials.rail, rail as PayoutRail))
        .limit(1);
    const sealed = rows[0]?.secret;
    return sealed
        ? (JSON.parse(dataKey.decrypt(sealed)) as Record<string, string>)
        : null;
}

export async function putRailSecret(
    db: Exec,
    dataKey: DataKey,
    rail: PayoutRail,
    secret: Record<string, string>
) {
    const sealed = dataKey.encrypt(JSON.stringify(secret));
    await db
        .insert(payoutRailCredentials)
        .values({ rail, secret: sealed })
        .onConflictDoUpdate({
            target: payoutRailCredentials.rail,
            set: { secret: sealed, updatedAt: new Date() },
        });
}

/** Which rails have a secret set, with the last 4 characters of its main value. */
export async function railCredentialViews(db: Exec, dataKey: DataKey | null) {
    const rows = await db.select().from(payoutRailCredentials);
    return rows.map((r) => {
        let last4: string | null = null;
        if (dataKey) {
            const values = Object.values(
                JSON.parse(dataKey.decrypt(r.secret)) as Record<string, string>
            );
            last4 = values[0]?.slice(-4) ?? null;
        }
        return {
            rail: r.rail,
            set: true,
            last4,
            updatedAt: r.updatedAt.toISOString(),
        };
    });
}

export async function hasRailCredentials(
    db: Exec,
    rail: string
): Promise<boolean> {
    const rows = await db
        .select({ rail: payoutRailCredentials.rail })
        .from(payoutRailCredentials)
        .where(eq(payoutRailCredentials.rail, rail as PayoutRail))
        .limit(1);
    return rows.length > 0;
}
