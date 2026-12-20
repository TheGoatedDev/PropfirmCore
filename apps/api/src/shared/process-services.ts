import { asValue } from "awilix";
import type { DataKey } from "./data-key.ts";
import { createDataKey } from "./data-key.ts";
import { env } from "./env.ts";
import { createMailer, disabledMailer } from "./mailer.ts";

/** Mailer, data key and trader URL from env, for main.ts and worker.ts. */
export function processServices() {
    return {
        dataKey: asValue<DataKey | null>(
            env.DATA_ENCRYPTION_KEY
                ? createDataKey(env.DATA_ENCRYPTION_KEY)
                : null
        ),
        mailer: asValue(
            env.SMTP_URL
                ? createMailer(env.SMTP_URL, env.MAIL_FROM)
                : disabledMailer
        ),
        traderUrl: asValue(env.TRADER_URL),
    };
}
