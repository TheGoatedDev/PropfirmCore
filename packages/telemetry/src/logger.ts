import pino from "pino";

export type Logger = pino.Logger;

export type LoggerOptions = {
    level: pino.LevelWithSilent;
    nodeEnv: string;
    /** 1 = stdout, 2 = stderr. CLIs log to stderr so stdout stays for output. */
    destination?: 1 | 2;
};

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
