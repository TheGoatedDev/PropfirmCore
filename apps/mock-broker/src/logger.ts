import pino from "pino";
import { env } from "./env.ts";

const level = env.LOG_LEVEL;
const pretty = env.NODE_ENV !== "production" && level !== "silent";

export const log = pino(
    {
        level,
        ...(pretty
            ? {
                  transport: {
                      target: "pino-pretty",
                      options: { destination: 2 },
                  },
              }
            : {}),
    },
    pretty ? undefined : pino.destination(2),
);
