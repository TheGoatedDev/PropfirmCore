import { createDb } from "@propfirmcore/db";
import { asValue } from "awilix";
import { createAppContainer, type FirmHolder } from "@/container.ts";
import { loadBrokerSecrets } from "@/modules/brokers/index.ts";
import { ensureFirm, loadLiveFirm } from "@/modules/firm/index.ts";
import { connectIngest, runIngestWorker } from "@/modules/ingest/index.ts";
import { env } from "@/shared/env.ts";
import { log } from "@/shared/logger.ts";

const { db, sql } = createDb(env.DATABASE_URL);
const container = createAppContainer().register({
    db: asValue(db),
    firmHolder: asValue<FirmHolder>({
        current: await ensureFirm(db, env.FIRM_CONFIG_PATH),
    }),
});
const { firmHolder, secrets } = container.cradle;
await loadBrokerSecrets(db, secrets);
await sql.listen("firm_config", async () => {
    try {
        firmHolder.current = await loadLiveFirm(db);
        await loadBrokerSecrets(db, secrets);
    } catch (err) {
        log.error({ err }, "firm reload");
    }
});
const nc = await connectIngest(env.NATS_URL, env.NATS_TOKEN);
await runIngestWorker(nc, container);
