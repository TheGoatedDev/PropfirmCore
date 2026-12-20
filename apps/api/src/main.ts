import { serve } from "@hono/node-server";
import { loadRoles } from "@propfirmcore/access/server";
import { createDb } from "@propfirmcore/db";
import { onShutdown } from "@propfirmcore/telemetry";
import { asFunction, asValue } from "awilix";
import { createApp } from "@/app.ts";
import type { FirmHolder } from "@/container.ts";
import { createAppContainer } from "@/container.ts";
import { activeAffiliateByCode } from "@/modules/affiliates/index.ts";
import { bootstrapAdmin } from "@/modules/auth/index.ts";
import { loadBrokerSecrets } from "@/modules/brokers/index.ts";
import { loadCheckoutSecrets } from "@/modules/checkout/infrastructure/checkout-credentials.ts";
import { stripeSettings } from "@/modules/checkout/infrastructure/stripe-checkout.ts";
import { ensureFirm, loadLiveFirm } from "@/modules/firm/index.ts";
import { connectIngest, natsPublish } from "@/modules/ingest/index.ts";
import { loadKycSecrets } from "@/modules/kyc/infrastructure/kyc-credentials.ts";
import { kycSettings } from "@/modules/kyc/infrastructure/kyc-settings.ts";
import { createAuth } from "@/shared/auth.ts";
import { env } from "@/shared/env.ts";
import { log } from "@/shared/logger.ts";
import { processServices } from "@/shared/process-services.ts";
import { reloadJob } from "@/shared/reload-job.ts";

const { db, pool, listen } = createDb(env.DATABASE_URL);
const nc = await connectIngest(env.NATS_URL, env.NATS_TOKEN);

const holder: FirmHolder = {
    current: await ensureFirm(db, env.FIRM_CONFIG_PATH),
};
// Sign-in from any Brand host passes Better Auth's origin check.
const schemes = env.NODE_ENV === "production" ? ["https"] : ["https", "http"];
const trustedOrigins = () => [
    ...env.CORS_ORIGINS,
    ...holder.current.brands.flatMap((b) =>
        b.hosts.flatMap((h) => schemes.map((s) => `${s}://${h}`))
    ),
];

const container = createAppContainer().register({
    db: asValue(db),
    firmHolder: asValue(holder),
    auth: asFunction(({ db: scopedDb }) =>
        createAuth(scopedDb, {
            secret: env.BETTER_AUTH_SECRET,
            baseURL: env.BETTER_AUTH_URL,
            trustedOrigins,
            referrerOf: async (code) =>
                holder.current.modules.affiliates
                    ? ((await activeAffiliateByCode(scopedDb, code))?.userId ??
                      null)
                    : null,
        })
    ).singleton(),
    trustProxy: asValue(env.TRUST_PROXY),
    publish: asValue(natsPublish(nc)),
    corsOrigins: asValue(env.CORS_ORIGINS),
    problemBaseUrl: asValue(env.PROBLEM_BASE_URL ?? env.BETTER_AUTH_URL),
    strictResponses: asValue(env.NODE_ENV !== "production"),
    ...processServices(),
});
const { auth, firmHolder, secrets } = container.cradle;
await loadBrokerSecrets(db, secrets);
stripeSettings.returnUrl = env.TRADER_URL;
stripeSettings.apiUrl = env.STRIPE_API_URL;
await loadCheckoutSecrets(db);
kycSettings.traderUrl = env.TRADER_URL;
await loadKycSecrets(db);

if (env.BOOTSTRAP_ADMIN_EMAIL && env.BOOTSTRAP_ADMIN_PASSWORD) {
    await bootstrapAdmin(db, auth, {
        email: env.BOOTSTRAP_ADMIN_EMAIL,
        password: env.BOOTSTRAP_ADMIN_PASSWORD,
    });
}

// A NOTIFY from replaceRole/replaceFirm: one wide event per reload run.
const reloadRoles = () => reloadJob("roles_reload", () => loadRoles(db));
// onlisten runs on every (re)connect: catch NOTIFYs missed while down.
const unlistenRoles = await listen("firm_roles", reloadRoles, reloadRoles);
await loadRoles(db);

const unlistenFirm = await listen("firm_config", () =>
    reloadJob("firm_reload", async () => {
        firmHolder.current = await loadLiveFirm(db);
        await loadBrokerSecrets(db, secrets);
        await loadCheckoutSecrets(db);
        await loadKycSecrets(db);
    })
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
