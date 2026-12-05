import { createDb } from "@propfirmcore/db";
import { onShutdown, withEvent } from "@propfirmcore/telemetry";
import { asValue } from "awilix";
import { createAppContainer, type FirmHolder } from "@/container.ts";
import { loadBrokerSecrets } from "@/modules/brokers/index.ts";
import { ensureFirm, loadLiveFirm } from "@/modules/firm/index.ts";
import { connectIngest, runIngestWorker } from "@/modules/ingest/index.ts";
import { env } from "@/shared/env.ts";
import { log } from "@/shared/logger.ts";

const { db, pool, listen } = createDb(env.DATABASE_URL);
const container = createAppContainer().register({
    db: asValue(db),
    firmHolder: asValue<FirmHolder>({
        current: await ensureFirm(db, env.FIRM_CONFIG_PATH),
    }),
});
const { firmHolder, secrets } = container.cradle;
await loadBrokerSecrets(db, secrets);
const unlisten = await listen("firm_config", () =>
    withEvent(
        "job firm_reload",
        { "app.job.name": "firm_reload" },
        async () => {
            firmHolder.current = await loadLiveFirm(db);
            await loadBrokerSecrets(db, secrets);
        },
    ).catch(() => undefined),
);
const nc = await connectIngest(env.NATS_URL, env.NATS_TOKEN);
const worker = await runIngestWorker(nc, container);
onShutdown(async () => {
    // Stop pulling, finish the current run (its event included), then close.
    await worker.stop();
    await nc.drain();
    await unlisten();
    await pool.end();
    log.info("worker stopped");
});
