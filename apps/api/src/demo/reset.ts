/**
 * Nightly reset of the public demo: wipe every app table, reseed the Firm and
 * the bootstrap admin, tell the running API and worker to reload, then add the
 * demo data through the API. Refuses unless DEMO_RESET=enabled, so a firm's
 * own deployment can never run it by accident.
 */
import { createDb } from "@propfirmcore/db";
import { event, withEvent } from "@propfirmcore/telemetry";
import { sql } from "drizzle-orm";
import { bootstrapAdmin } from "@/modules/auth/index.ts";
import { ensureFirm } from "@/modules/firm/index.ts";
import { createAuth } from "@/shared/auth.ts";
import { env } from "@/shared/env.ts";
import { log } from "@/shared/logger.ts";
import { seedDemo } from "./seed.ts";

if (env.DEMO_RESET !== "enabled") {
    log.error("refusing: set DEMO_RESET=enabled on the demo deployment only");
    process.exit(2);
}
const admin = {
    email: env.BOOTSTRAP_ADMIN_EMAIL,
    password: env.BOOTSTRAP_ADMIN_PASSWORD,
};
if (!(admin.email && admin.password)) {
    log.error(
        "BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD are required"
    );
    process.exit(2);
}
const creds = { email: admin.email, password: admin.password };
const local = `http://localhost:${env.PORT}`;

const { db, pool } = createDb(env.DATABASE_URL);
try {
    await withEvent(
        "job demo_reset",
        { "app.job.name": "demo_reset" },
        async () => {
            // Migrations live in the drizzle schema and stay.
            const tables = await db.execute<{ t: string }>(
                sql`select quote_ident(tablename) as t from pg_tables where schemaname = 'public'`
            );
            const list = tables.rows.map((r) => r.t).join(", ");
            if (list) {
                await db.execute(
                    sql.raw(`truncate ${list} restart identity cascade`)
                );
            }

            await ensureFirm(db, env.FIRM_CONFIG_PATH);
            const auth = createAuth(db, {
                secret: env.BETTER_AUTH_SECRET,
                baseURL: env.BETTER_AUTH_URL,
                trustedOrigins: env.CORS_ORIGINS,
            });
            await bootstrapAdmin(db, auth, creds);
            // The API and worker reload the Firm, broker secrets and roles.
            await db.execute(sql`notify firm_config`);
            await db.execute(sql`notify firm_roles`);
            // shortcut: a fixed wait for the reload, upgrade to polling the Firm id if a reset ever races it.
            await new Promise((r) => setTimeout(r, 1500));

            const seeded = await seedDemo({
                base: `${local}/v1`,
                origin: new URL(env.BETTER_AUTH_URL).origin,
                admin: creds,
            });
            event.set({
                "app.demo.trader_count": seeded.traders,
                "app.trading_account.count": seeded.accounts,
                "app.payment.count": seeded.payments,
                "app.payout.count": seeded.payouts,
            });
            log.info(seeded, "demo reset done");
        }
    );
} finally {
    await pool.end();
}
