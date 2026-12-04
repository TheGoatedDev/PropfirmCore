import { createDb } from "@propfirmcore/db";
import { loadBrokerSecrets } from "@/modules/brokers/index.ts";
import { ensureFirm, loadLiveFirm } from "@/modules/firm/index.ts";
import { connectIngest, runIngestWorker } from "@/modules/ingest/index.ts";
import { env } from "@/shared/env.ts";
import { log } from "@/shared/logger.ts";

const { db, sql } = createDb(env.DATABASE_URL);
const holder = { current: await ensureFirm(db, env.FIRM_CONFIG_PATH) };
await loadBrokerSecrets(db);
await sql.listen("firm_config", async () => {
    try {
        holder.current = await loadLiveFirm(db);
        await loadBrokerSecrets(db);
    } catch (err) {
        log.error({ err }, "firm reload");
    }
});
const nc = await connectIngest(env.NATS_URL, env.NATS_TOKEN);
await runIngestWorker(nc, db, () => holder.current);
