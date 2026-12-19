import pino from "pino";

export type Logger = pino.Logger;

export interface LoggerOptions {
    /** 1 = stdout, 2 = stderr. CLIs log to stderr so stdout stays for output. */
    destination?: 1 | 2;
    level: pino.LevelWithSilent;
    nodeEnv: string;
}

/** Pretty outside production unless silent; JSON lines otherwise. */
export function createLogger({
    level,
    nodeEnv,
    destination = 1,
}: LoggerOptions): Logger {
    const pretty = nodeEnv !== "production" && level !== "silent";
    if (pretty) {
        return pino({
            level,
            transport: { target: "pino-pretty", options: { destination } },
        });
    }
    return pino({ level }, pino.destination(destination));
}
