import { createHash } from "node:crypto";
import { z } from "@hono/zod-openapi";
import type { Db } from "@propfirmcore/db";
import { idempotencyKeys } from "@propfirmcore/db";
import { event } from "@propfirmcore/telemetry";
import type { SQL } from "drizzle-orm";
import { and, eq, isNull, lt, sql } from "drizzle-orm";
import type { Context, MiddlewareHandler } from "hono";
import type { Auth } from "./auth.ts";
import { failureResponse } from "./errors.ts";

/** Request headers for a POST that moves money or calls a bridge. */
export const idempotencyHeaderSchema = z.object({
    "idempotency-key": z.string().min(1).max(255).openapi({
        description:
            "Unique per operation, such as a UUID. A retry with the same key replays the first response.",
        example: "8e0f2c1a-6f4b-4b8e-9a51-0c2d6d1f3e77",
    }),
});

// Only these response headers are replayed; never cookies.
const kept = ["content-type", "location"];

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

function keptHeaders(res: Response): Record<string, string> {
    const headers: Record<string, string> = {};
    for (const name of kept) {
        const v = res.headers.get(name);
        if (v) {
            headers[name] = v;
        }
    }
    return headers;
}

// Far past the 30s request timeout, so an older in-flight claim belongs to a dead process.
const abandonedAfter = sql`now() - interval '5 minutes'`;

/** Claims an abandoned in-flight key; one caller wins. */
async function takeOver(db: Db, where: SQL | undefined): Promise<boolean> {
    const rows = await db
        .update(idempotencyKeys)
        .set({ createdAt: new Date() })
        .where(
            and(
                where,
                isNull(idempotencyKeys.status),
                lt(idempotencyKeys.createdAt, abandonedAfter)
            )
        )
        .returning({ key: idempotencyKeys.key });
    return rows.length > 0;
}

/**
 * The key is already claimed: the stored answer, a 409/422, or null when
 * this request took over an abandoned claim and should run.
 */
async function whenTaken(
    c: Context,
    db: Db,
    where: SQL | undefined,
    requestHash: string
): Promise<Response | null> {
    const [row] = await db.select().from(idempotencyKeys).where(where).limit(1);
    // Freed (a 5xx) between our insert and this read: the client retries.
    if (!row) {
        return failureResponse(c, "idempotency_key_in_use");
    }
    if (row.requestHash !== requestHash) {
        return failureResponse(c, "idempotency_key_reused");
    }
    if (row.status === null) {
        return (await takeOver(db, where))
            ? null
            : failureResponse(c, "idempotency_key_in_use");
    }
    event.set({ "app.idempotency.replayed": true });
    return new Response(row.body, {
        status: row.status,
        headers: { ...row.headers, "Idempotent-Replayed": "true" },
    });
}

/**
 * Stores the first response to a POST carrying Idempotency-Key and replays
 * it on retry. Routes that require the header say so in their schema.
 */
export function idempotency(): MiddlewareHandler<{
    Variables: { scope: { cradle: { db: Db; auth: Auth } } };
}> {
    return async (c, next) => {
        const deps = c.var.scope.cradle;
        const key = c.req.header("idempotency-key");
        // Better Auth's own POSTs set cookies; leave them alone.
        if (
            c.req.method !== "POST" ||
            !key ||
            key.length > 255 ||
            c.req.path.startsWith("/v1/auth/")
        ) {
            return next();
        }
        const session = await deps.auth.api.getSession({
            headers: c.req.raw.headers,
        });
        const bearer = c.req.header("authorization");
        const scope =
            session?.user.id ??
            (bearer ? `key:${sha256(bearer)}` : "anonymous");
        const requestHash = sha256(
            `${c.req.method} ${c.req.path}\n${await c.req.text()}`
        );

        // Keys live 24h. Sweeping on write keeps an expired key from replaying.
        await deps.db
            .delete(idempotencyKeys)
            .where(
                lt(idempotencyKeys.createdAt, sql`now() - interval '24 hours'`)
            );

        const claimed = await deps.db
            .insert(idempotencyKeys)
            .values({
                scope,
                key,
                method: c.req.method,
                path: c.req.path,
                requestHash,
            })
            .onConflictDoNothing()
            .returning({ key: idempotencyKeys.key });

        const where = and(
            eq(idempotencyKeys.scope, scope),
            eq(idempotencyKeys.key, key)
        );

        if (claimed.length === 0) {
            const answer = await whenTaken(c, deps.db, where, requestHash);
            if (answer) {
                return answer;
            }
        }

        await next();

        // A 5xx is not an answer: free the key so a retry runs again.
        if (c.res.status >= 500) {
            await deps.db.delete(idempotencyKeys).where(where);
            return;
        }
        const headers = keptHeaders(c.res);
        await deps.db
            .update(idempotencyKeys)
            .set({
                status: c.res.status,
                body: await c.res.clone().text(),
                headers,
            })
            .where(where);
    };
}
