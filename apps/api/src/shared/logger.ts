import type { Logger } from "@propfirmcore/telemetry";
import { createLogger } from "@propfirmcore/telemetry";
import { logEnv as env } from "./log-env.ts";

export const log: Logger = createLogger({
    level: env.LOG_LEVEL,
    nodeEnv: env.NODE_ENV,
});
