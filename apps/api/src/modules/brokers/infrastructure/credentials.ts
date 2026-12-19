import { createHash } from "node:crypto";
import type { Db, Exec } from "@propfirmcore/db";
import { apikey, brokers } from "@propfirmcore/db";
import { event } from "@propfirmcore/telemetry";
import { and, eq, gt, sql } from "drizzle-orm";
import { err, ok, ResultAsync } from "neverthrow";
import type { Auth } from "@/shared/auth.ts";

export const ingestKeyPrefix = "pfc_ik_";

export interface BrokerSecret {
    bridgeDisabledAt?: Date | null;
    bridgeKey: string | null;
    hasIngestKey: boolean;
    /** The key a rotation replaced, signed with until `previousUntil`. */
    previousBridgeKey?: string | null;
    previousUntil?: Date | null;
}

/** Failed deliveries in a row that disable a Broker's bridge. */
export const bridgeFailureLimit = 5;

/** How long a replaced Bridge key keeps signing, so bridges can roll over. */
export const bridgeKeyOverlap = sql`interval '24 hours'`;

/** brokerId -> secrets. Process-wide; reloaded on `firm_config` NOTIFY. */
export type BrokerSecrets = Map<string, BrokerSecret>;

export const brokerSecrets: BrokerSecrets = new Map();

/** How the Better Auth apiKey plugin stores a key: SHA-256, base64url. */
export function hashKey(key: string): string {
    return createHash("sha256").update(key).digest("base64url");
}

/** Keys to sign with: the current one, plus the replaced one while it lasts. */
export function bridgeKeysOf(
    secrets: BrokerSecrets,
    brokerId: string,
    now = new Date()
): string[] {
    const s = secrets.get(brokerId);
    if (!s?.bridgeKey) {
        return [];
    }
    const keepPrevious =
        s.previousBridgeKey && s.previousUntil && s.previousUntil > now;
    return keepPrevious
        ? [s.bridgeKey, s.previousBridgeKey as string]
        : [s.bridgeKey];
}

export async function loadBrokerSecrets(
    db: Db,
    into: BrokerSecrets = brokerSecrets
): Promise<BrokerSecrets> {
    const [rows, keys] = await Promise.all([
        db
            .select({
                id: brokers.id,
                bridgeKey: brokers.bridgeKey,
                previousBridgeKey: brokers.bridgeKeyPrevious,
                previousUntil: brokers.bridgeKeyPreviousUntil,
                bridgeDisabledAt: brokers.bridgeDisabledAt,
            })
            .from(brokers),
        db.selectDistinct({ id: apikey.referenceId }).from(apikey),
    ]);
    const withKey = new Set(keys.map((k) => k.id));
    into.clear();
    for (const r of rows) {
        into.set(r.id, {
            hasIngestKey: withKey.has(r.id),
            bridgeKey: r.bridgeKey,
            previousBridgeKey: r.previousBridgeKey,
            previousUntil: r.previousUntil,
            bridgeDisabledAt: r.bridgeDisabledAt,
        });
    }
    return into;
}

/** Store a known Ingest key for a Broker (seed files, dev only). */
export async function putIngestKey(
    tx: Exec,
    brokerId: string,
    key: string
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
    brokerId: string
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
        })()
    );
}

export function revokeIngestKey(
    db: Db,
    brokerId: string
): ResultAsync<void, "not_found"> {
    return new ResultAsync(
        (async () => {
            if (!(await brokerExists(db, brokerId))) {
                return err("not_found" as const);
            }
            await db.delete(apikey).where(eq(apikey.referenceId, brokerId));
            await notify(db);
            return ok();
        })()
    );
}

export function setBridgeKey(
    db: Db,
    brokerId: string,
    key: string | null
): ResultAsync<void, "not_found"> {
    return new ResultAsync(
        db.transaction(async (tx) => {
            const [current] = await tx
                .select({ bridgeKey: brokers.bridgeKey })
                .from(brokers)
                .where(eq(brokers.id, brokerId))
                .for("update");
            if (!current) {
                return err("not_found" as const);
            }
            // A rotation keeps the old key signing for a while; a clear drops both.
            const rotated =
                key !== null &&
                current.bridgeKey !== null &&
                current.bridgeKey !== key;
            await tx
                .update(brokers)
                .set({
                    bridgeKey: key,
                    bridgeKeyPrevious: rotated ? current.bridgeKey : null,
                    bridgeKeyPreviousUntil: rotated
                        ? sql`now() + ${bridgeKeyOverlap}`
                        : null,
                })
                .where(eq(brokers.id, brokerId));
            await tx.execute(sql`notify firm_config`);
            return ok();
        })
    );
}

/** Clear a disabled bridge: deliveries go out again. */
export function enableBridge(
    db: Db,
    brokerId: string
): ResultAsync<void, "not_found"> {
    return new ResultAsync(
        db.transaction(async (tx) => {
            const rows = await tx
                .update(brokers)
                .set({ bridgeFailureCount: 0, bridgeDisabledAt: null })
                .where(eq(brokers.id, brokerId))
                .returning({ id: brokers.id });
            if (!rows.length) {
                return err("not_found" as const);
            }
            await tx.execute(sql`notify firm_config`);
            return ok();
        })
    );
}

/** What a webhook bridge reports after each delivery's last attempt. */
export interface BridgeHealth {
    failed: () => Promise<void>;
    succeeded: () => Promise<void>;
}

/**
 * Counts failed deliveries in a row on the Broker row. The one that reaches
 * `bridgeFailureLimit` disables the bridge and NOTIFYs, so every process
 * stops calling it and Admins see it on the Broker. Runs outside the
 * caller's transaction, so a rollback still counts the failure.
 */
export function bridgeHealth(db: Db, brokerId: string): BridgeHealth {
    return {
        async succeeded() {
            await db
                .update(brokers)
                .set({ bridgeFailureCount: 0 })
                .where(
                    and(
                        eq(brokers.id, brokerId),
                        gt(brokers.bridgeFailureCount, 0)
                    )
                );
        },
        async failed() {
            const next = sql`${brokers.bridgeFailureCount} + 1`;
            const [row] = await db
                .update(brokers)
                .set({
                    bridgeFailureCount: next,
                    bridgeDisabledAt: sql`case when ${next} >= ${bridgeFailureLimit} then coalesce(${brokers.bridgeDisabledAt}, now()) else ${brokers.bridgeDisabledAt} end`,
                })
                .where(eq(brokers.id, brokerId))
                .returning({ count: brokers.bridgeFailureCount });
            if (row?.count === bridgeFailureLimit) {
                event.set({ "app.broker.bridge_disabled": true });
                await db.execute(sql`notify firm_config`);
            }
        },
    };
}
