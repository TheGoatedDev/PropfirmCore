import { createHash } from "node:crypto";
import { apikey, brokers, type Db, type Exec } from "@propfirmcore/db";
import { eq, sql } from "drizzle-orm";
import { err, ok, ResultAsync } from "neverthrow";
import type { Auth } from "@/shared/auth.ts";

export const ingestKeyPrefix = "pfc_ik_";

export type BrokerSecret = {
    hasIngestKey: boolean;
    bridgeKey: string | null;
};

/** brokerId -> secrets. Process-wide; reloaded on `firm_config` NOTIFY. */
export type BrokerSecrets = Map<string, BrokerSecret>;

export const brokerSecrets: BrokerSecrets = new Map();

/** How the Better Auth apiKey plugin stores a key: SHA-256, base64url. */
export function hashKey(key: string): string {
    return createHash("sha256").update(key).digest("base64url");
}

export function bridgeKeyOf(
    secrets: BrokerSecrets,
    brokerId: string,
): string | undefined {
    return secrets.get(brokerId)?.bridgeKey ?? undefined;
}

export async function loadBrokerSecrets(
    db: Db,
    into: BrokerSecrets = brokerSecrets,
): Promise<BrokerSecrets> {
    const [rows, keys] = await Promise.all([
        db
            .select({ id: brokers.id, bridgeKey: brokers.bridgeKey })
            .from(brokers),
        db.selectDistinct({ id: apikey.referenceId }).from(apikey),
    ]);
    const withKey = new Set(keys.map((k) => k.id));
    into.clear();
    for (const r of rows) {
        into.set(r.id, {
            hasIngestKey: withKey.has(r.id),
            bridgeKey: r.bridgeKey,
        });
    }
    return into;
}

/** Store a known Ingest key for a Broker (seed files, dev only). */
export async function putIngestKey(
    tx: Exec,
    brokerId: string,
    key: string,
): Promise<void> {
    await tx.delete(apikey).where(eq(apikey.referenceId, brokerId));
    await tx.insert(apikey).values({
        referenceId: brokerId,
        name: "ingest",
        key: hashKey(key),
        start: key.slice(0, 6),
    });
}

async function brokerExists(db: Db, brokerId: string): Promise<boolean> {
    const rows = await db
        .select({ id: brokers.id })
        .from(brokers)
        .where(eq(brokers.id, brokerId));
    return rows.length > 0;
}

async function notify(db: Db) {
    await db.execute(sql`notify firm_config`);
}

/**
 * One Ingest key per Broker, from the Better Auth apiKey plugin
 * (referenceId = Broker id). Returns the new plaintext key once.
 */
export function rotateIngestKey(
    db: Db,
    auth: Auth,
    brokerId: string,
): ResultAsync<string, "not_found"> {
    return new ResultAsync(
        (async () => {
            if (!(await brokerExists(db, brokerId))) {
                return err("not_found" as const);
            }
            await db.delete(apikey).where(eq(apikey.referenceId, brokerId));
            const created = await auth.api.createApiKey({
                body: { userId: brokerId, name: "ingest" },
            });
            await notify(db);
            return ok(created.key);
        })(),
    );
}

export function revokeIngestKey(
    db: Db,
    brokerId: string,
): ResultAsync<void, "not_found"> {
    return new ResultAsync(
        (async () => {
            if (!(await brokerExists(db, brokerId))) {
                return err("not_found" as const);
            }
            await db.delete(apikey).where(eq(apikey.referenceId, brokerId));
            await notify(db);
            return ok();
        })(),
    );
}

export function setBridgeKey(
    db: Db,
    brokerId: string,
    key: string | null,
): ResultAsync<void, "not_found"> {
    return new ResultAsync(
        db.transaction(async (tx) => {
            const rows = await tx
                .update(brokers)
                .set({ bridgeKey: key })
                .where(eq(brokers.id, brokerId))
                .returning({ id: brokers.id });
            if (!rows.length) return err("not_found" as const);
            await tx.execute(sql`notify firm_config`);
            return ok();
        }),
    );
}
