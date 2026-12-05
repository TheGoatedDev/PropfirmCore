import { event } from "@propfirmcore/telemetry";
import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "@/container.ts";
import { matchIngestKey } from "@/modules/brokers/index.ts";
import { Problem } from "@/shared/problem.ts";

/** The key from `Authorization: Bearer <key>`. */
export function bearerKey(header: string | undefined): string | undefined {
    const m = header?.match(/^Bearer\s+(\S+)$/i);
    return m?.[1];
}

export function requireIngestKey(): MiddlewareHandler<AppEnv> {
    return async (c, next) => {
        const id = matchIngestKey(
            c.var.scope.cradle.secrets,
            bearerKey(c.req.header("authorization")),
        );
        if (!id) throw new Problem(401);
        event.set({ "app.auth.method": "api_key", "app.broker.id": id });
        await next();
    };
}
