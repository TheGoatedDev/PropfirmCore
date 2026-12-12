import { createEnv } from "@t3-oss/env-core";
import { z } from "zod";

const logLevel = z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info");

export const env = createEnv({
    server: {
        LOG_LEVEL: logLevel,
        NODE_ENV: z.string().default("development"),
        BASE_URL: z.url().default("http://localhost:3000"),
        MOCK_INGEST_KEY: z.string().min(1).default("dev"),
        MOCK_BROKER_PORT: z.coerce.number().int().default(4000),
        TICK_MS: z.coerce.number().int().positive().default(1000),
        /** The Bridge key the API sends; unset accepts any. */
        MOCK_BRIDGE_KEY: z.string().min(1).optional(),
        /** Comma-separated trading account ids to drive; empty seeds a book. */
        ACCOUNT_IDS: z
            .string()
            .default("")
            .transform((s) =>
                s
                    .split(",")
                    .map((id) => id.trim())
                    .filter(Boolean),
            ),
    },
    runtimeEnv: process.env,
    emptyStringAsUndefined: true,
});
