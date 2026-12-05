import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema/index.ts";
import { traceDrizzleQueries } from "./tracing.ts";

export function createDb(url: string) {
    traceDrizzleQueries();
    const sql = postgres(url);
    const db = drizzle(sql, { schema });
    return { db, sql };
}

export type Db = ReturnType<typeof createDb>["db"];
