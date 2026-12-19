import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema/index.ts";

/**
 * Drizzle over a node-postgres Pool, so the `pg` auto-instrumentation traces
 * every query. `listen` holds its own connection for LISTEN/NOTIFY.
 */
export function createDb(url: string) {
    const pool = new pg.Pool({ connectionString: url });
    const db = drizzle({ client: pool, schema });
    return {
        db,
        pool,
        listen: (
            channel: string,
            onNotify: () => unknown,
            onConnect?: () => unknown
        ) => listen(url, channel, onNotify, onConnect),
    };
}

/**
 * LISTEN on `channel` with a dedicated client that reconnects when it drops.
 * `onConnect` runs on every (re)connect, to catch NOTIFYs missed while down.
 * Resolves once listening; the returned function stops it.
 */
async function listen(
    url: string,
    channel: string,
    onNotify: () => unknown,
    onConnect?: () => unknown
): Promise<() => Promise<void>> {
    let client: pg.Client | undefined;
    let stopped = false;
    const connect = async (): Promise<void> => {
        const c = new pg.Client({ connectionString: url });
        c.on("notification", (n) => {
            if (n.channel === channel) {
                void onNotify();
            }
        });
        c.on("error", () => {
            if (stopped) {
                return;
            }
            client = undefined;
            void c.end().catch(() => undefined);
            setTimeout(() => void connect().catch(() => undefined), 1000);
        });
        await c.connect();
        await c.query(`LISTEN ${pg.escapeIdentifier(channel)}`);
        client = c;
        if (onConnect) {
            void onConnect();
        }
    };
    await connect();
    return async () => {
        stopped = true;
        await client?.end();
    };
}

export type Db = ReturnType<typeof createDb>["db"];

/** The handle inside `db.transaction(async (tx) => …)`. */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Either the pool or an open transaction. */
export type Exec = Db | Tx;
