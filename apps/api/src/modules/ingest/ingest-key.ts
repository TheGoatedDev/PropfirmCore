import { event } from "@propfirmcore/telemetry";
import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "@/container.ts";
import { hashKey, matchIngestKey } from "@/modules/brokers/index.ts";
import { Problem } from "@/shared/problem.ts";

/** The key from `Authorization: Bearer <key>`. */
export function bearerKey(header: string | undefined): string | undefined {
    const m = header?.match(/^Bearer\s+(\S+)$/i);
    return m?.[1];
}

export function requireIngestKey(): MiddlewareHandler<AppEnv> {
    return async (c, next) => {
        const key = bearerKey(c.req.header("authorization"));
        const id = matchIngestKey(c.var.scope.cradle.secrets, key);
        if (!id || !key) throw new Problem(401);
        event.set({
            "app.auth.method": "api_key",
            "app.broker.id": id,
            // Stable and not secret: the first 12 hex of the stored SHA-256.
            "app.api_key.id": hashKey(key).slice(0, 12),
        });
        await next();
    };
}
