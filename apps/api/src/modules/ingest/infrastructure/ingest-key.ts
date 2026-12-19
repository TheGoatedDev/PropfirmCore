import { event } from "@propfirmcore/telemetry";
import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "@/container.ts";
import { Problem } from "@/shared/problem.ts";

const bearerPattern = /^Bearer\s+(?<key>\S+)$/iu;

/** The key from `Authorization: Bearer <key>`. */
export function bearerKey(header: string | undefined): string | undefined {
    return header?.match(bearerPattern)?.groups?.key;
}

/** A Broker's Ingest key, checked by the Better Auth apiKey plugin. */
export function requireIngestKey(): MiddlewareHandler<AppEnv> {
    return async (c, next) => {
        const key = bearerKey(c.req.header("authorization"));
        if (!key) {
            throw new Problem(401);
        }
        const verified = await c.var.scope.cradle.auth.api.verifyApiKey({
            body: { key },
        });
        const found = verified.valid ? verified.key : null;
        // Only a Broker's key counts, whatever else the plugin holds.
        if (!(found && c.var.scope.cradle.secrets.has(found.referenceId))) {
            throw new Problem(401);
        }
        c.set("brokerId", found.referenceId);
        event.set({
            "app.auth.method": "api_key",
            "app.broker.id": found.referenceId,
            // The key's row id: stable and not secret.
            "app.api_key.id": found.id,
        });
        await next();
    };
}
