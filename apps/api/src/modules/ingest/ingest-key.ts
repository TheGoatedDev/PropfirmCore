import type { MiddlewareHandler } from "hono";
import { type BrokerSecrets, matchIngestKey } from "@/modules/brokers/index.ts";
import { Problem } from "@/shared/problem.ts";

export function requireIngestKey(secrets: BrokerSecrets): MiddlewareHandler {
    return async (c, next) => {
        const id = matchIngestKey(secrets, c.req.header("x-api-key"));
        if (!id) throw new Problem(401);
        await next();
    };
}
