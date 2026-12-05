import { serve } from "@hono/node-server";
import { loadRoles } from "@propfirmcore/access/server";
import { createDb } from "@propfirmcore/db";
import { onShutdown, withEvent } from "@propfirmcore/telemetry";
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

const { db, pool, listen } = createDb(env.DATABASE_URL);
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
    problemBaseUrl: asValue(env.PROBLEM_BASE_URL ?? env.BETTER_AUTH_URL),
    strictResponses: asValue(env.NODE_ENV !== "production"),
});
const { auth, firmHolder, secrets } = container.cradle;
await loadBrokerSecrets(db, secrets);

if (env.BOOTSTRAP_ADMIN_EMAIL && env.BOOTSTRAP_ADMIN_PASSWORD) {
    await bootstrapAdmin(db, auth, {
        email: env.BOOTSTRAP_ADMIN_EMAIL,
        password: env.BOOTSTRAP_ADMIN_PASSWORD,
    });
}

// A NOTIFY from replaceRole/replaceFirm: one wide event per reload run.
async function reloadRoles() {
    await withEvent(
        "job roles_reload",
        { "app.job.name": "roles_reload" },
        () => loadRoles(db),
    ).catch(() => undefined); // recorded on the event
}
// onlisten runs on every (re)connect: catch NOTIFYs missed while down.
const unlistenRoles = await listen("firm_roles", reloadRoles, reloadRoles);
await loadRoles(db);

const unlistenFirm = await listen("firm_config", () =>
    withEvent(
        "job firm_reload",
        { "app.job.name": "firm_reload" },
        async () => {
            firmHolder.current = await loadLiveFirm(db);
            await loadBrokerSecrets(db, secrets);
        },
    ).catch(() => undefined),
);

const app = createApp(container);

const server = serve({ fetch: app.fetch, port: env.PORT, hostname: "0.0.0.0" });
log.info({ port: env.PORT }, "api listening");
onShutdown(async () => {
    // Stop accepting, let in-flight requests finish, then close connections.
    await new Promise((r) => server.close(r));
    await nc.drain();
    await unlistenRoles();
    await unlistenFirm();
    await pool.end();
    log.info("api stopped");
});
