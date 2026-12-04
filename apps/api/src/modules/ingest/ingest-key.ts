import type { MiddlewareHandler } from "hono";
import { type BrokerSecrets, matchIngestKey } from "@/modules/brokers/index.ts";
import { Problem } from "@/shared/problem.ts";

/** The key from `Authorization: Bearer <key>`. */
export function bearerKey(header: string | undefined): string | undefined {
    const m = header?.match(/^Bearer\s+(\S+)$/i);
    return m?.[1];
}

export function requireIngestKey(secrets: BrokerSecrets): MiddlewareHandler {
    return async (c, next) => {
        const id = matchIngestKey(
            secrets,
            bearerKey(c.req.header("authorization")),
        );
        if (!id) throw new Problem(401);
        await next();
    };
}
