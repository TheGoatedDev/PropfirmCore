import type { Logger } from "@propfirmcore/telemetry";
import { createLogger } from "@propfirmcore/telemetry";
import { env } from "./env.ts";

export const log: Logger = createLogger({
    level: env.LOG_LEVEL,
    nodeEnv: env.NODE_ENV,
    destination: 2,
});
