import { serve } from "@hono/node-server";
import { loadRoles } from "@propfirmcore/access/server";
import { createDb } from "@propfirmcore/db";
import { createApp } from "@/app.ts";
import { bootstrapAdmin } from "@/modules/auth/index.ts";
import { brokerSecrets, loadBrokerSecrets } from "@/modules/brokers/index.ts";
import { ensureFirm, loadLiveFirm } from "@/modules/firm/index.ts";
import { connectIngest, natsPublish } from "@/modules/ingest/index.ts";
import { createAuth } from "@/shared/auth.ts";
import { env } from "@/shared/env.ts";
import { log } from "@/shared/logger.ts";

const { db, sql } = createDb(env.DATABASE_URL);

const firm = await ensureFirm(db, env.FIRM_CONFIG_PATH);
const holder = { current: firm };
await loadBrokerSecrets(db);

const auth = createAuth(db, {
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    trustedOrigins: env.CORS_ORIGINS,
});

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
        holder.current = await loadLiveFirm(db);
        await loadBrokerSecrets(db);
    } catch (err) {
        log.error({ err }, "firm reload");
    }
});

const nc = await connectIngest(env.NATS_URL, env.NATS_TOKEN);
const app = createApp({
    db,
    get firm() {
        return holder.current;
    },
    secrets: brokerSecrets,
    holder,
    auth,
    publish: natsPublish(nc),
    corsOrigins: env.CORS_ORIGINS,
});

serve({ fetch: app.fetch, port: env.PORT, hostname: "0.0.0.0" });
log.info({ port: env.PORT }, "api listening");
