import { serve } from "@hono/node-server";
import { loadRoles } from "@propfirmcore/access/server";
import { createDb } from "@propfirmcore/db";
import { asFunction, asValue } from "awilix";
import { createApp } from "@/app.ts";
import { createAppContainer, type FirmHolder } from "@/container.ts";
import { bootstrapAdmin } from "@/modules/auth/index.ts";
import { loadBrokerSecrets } from "@/modules/brokers/index.ts";
import { ensureFirm, loadLiveFirm } from "@/modules/firm/index.ts";
import { connectIngest, natsPublish } from "@/modules/ingest/index.ts";
import { createAuth } from "@/shared/auth.ts";
import { env } from "@/shared/env.ts";
import { log } from "@/shared/logger.ts";

const { db, sql } = createDb(env.DATABASE_URL);
const nc = await connectIngest(env.NATS_URL, env.NATS_TOKEN);

const container = createAppContainer().register({
    db: asValue(db),
    firmHolder: asValue<FirmHolder>({
        current: await ensureFirm(db, env.FIRM_CONFIG_PATH),
    }),
    auth: asFunction(({ db }) =>
        createAuth(db, {
            secret: env.BETTER_AUTH_SECRET,
            baseURL: env.BETTER_AUTH_URL,
            trustedOrigins: env.CORS_ORIGINS,
        }),
    ).singleton(),
    publish: asValue(natsPublish(nc)),
    corsOrigins: asValue(env.CORS_ORIGINS),
});
const { auth, firmHolder, secrets } = container.cradle;
await loadBrokerSecrets(db, secrets);

if (env.BOOTSTRAP_ADMIN_EMAIL && env.BOOTSTRAP_ADMIN_PASSWORD) {
    await bootstrapAdmin(db, auth, {
        email: env.BOOTSTRAP_ADMIN_EMAIL,
        password: env.BOOTSTRAP_ADMIN_PASSWORD,
    });
}

async function reloadRoles() {
    try {
        await loadRoles(db);
    } catch (err) {
        log.error({ err }, "roles reload");
    }
}
// onlisten runs on every (re)connect: catch NOTIFYs missed while down.
await sql.listen("firm_roles", reloadRoles, reloadRoles);
await loadRoles(db);

await sql.listen("firm_config", async () => {
    try {
        firmHolder.current = await loadLiveFirm(db);
        await loadBrokerSecrets(db, secrets);
    } catch (err) {
        log.error({ err }, "firm reload");
    }
});

const app = createApp(container);

serve({ fetch: app.fetch, port: env.PORT, hostname: "0.0.0.0" });
log.info({ port: env.PORT }, "api listening");
