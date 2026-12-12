import pino from "pino";
import { logEnv as env } from "./log-env.ts";

const level = env.LOG_LEVEL;
const pretty = env.NODE_ENV !== "production" && level !== "silent";

export const log = pino({
    level,
    ...(pretty ? { transport: { target: "pino-pretty" } } : {}),
});
