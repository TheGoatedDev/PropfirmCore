import { createEnv } from "@t3-oss/env-core";
import { z } from "zod";

/** What the logger needs; its own module, loads without the rest, so tests can log. */
export const logEnv = createEnv({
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
    },
    runtimeEnv: process.env,
    emptyStringAsUndefined: true,
});
