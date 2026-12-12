import { createEnv } from "@t3-oss/env-core";
import { z } from "zod";

export const env = createEnv({
    server: {
        LOG_LEVEL: z
            .enum([
                "fatal",
                "error",
                "warn",
                "info",
                "debug",
                "trace",
                "silent",
            ])
            .default("info"),
        NODE_ENV: z.string().default("development"),
        MOCK_INGEST_KEY: z.string().min(1).default("dev"),
        /** Set by main.ts on the child processes it forks. */
        INGEST_LOAD_WORKER: z.enum(["1"]).optional(),
    },
    runtimeEnv: process.env,
    emptyStringAsUndefined: true,
});
