import { createDb } from "@propfirmcore/db";
import { onShutdown } from "@propfirmcore/telemetry";
import { asValue } from "awilix";
import type { FirmHolder } from "@/container.ts";
import { createAppContainer } from "@/container.ts";
import { loadBrokerSecrets } from "@/modules/brokers/index.ts";
import { ensureFirm, loadLiveFirm } from "@/modules/firm/index.ts";
import {
    connectIngest,
    retryDueCloses,
    runIngestWorker,
} from "@/modules/ingest/index.ts";
import { reconcilePayouts } from "@/modules/payouts/application/reconcile-payouts.ts";
import { sweepWithdrawing } from "@/modules/payouts/index.ts";
import { env } from "@/shared/env.ts";
import { log } from "@/shared/logger.ts";
import { processServices } from "@/shared/process-services.ts";
import { reloadJob } from "@/shared/reload-job.ts";

const { db, pool, listen } = createDb(env.DATABASE_URL);
const container = createAppContainer().register({
    db: asValue(db),
    firmHolder: asValue<FirmHolder>({
        current: await ensureFirm(db, env.FIRM_CONFIG_PATH),
    }),
    ...processServices(),
});
const { firmHolder, secrets, dataKey } = container.cradle;
await loadBrokerSecrets(db, secrets);
const unlisten = await listen("firm_config", () =>
    reloadJob("firm_reload", async () => {
        firmHolder.current = await loadLiveFirm(db);
        await loadBrokerSecrets(db, secrets);
    })
);
const nc = await connectIngest(env.NATS_URL, env.NATS_TOKEN);
const worker = await runIngestWorker(nc, container);
// Every worker polls; reports apply once, so overlap is harmless.
const reconcile = setInterval(
    () =>
        void reloadJob("payout_reconcile", () =>
            reconcilePayouts(db, firmHolder.current, dataKey)
        ),
    10 * 60_000
);
// Breach closes the bridge has not confirmed yet: one wide event per run.
const closeRetry = setInterval(() => {
    reloadJob("close_retry", () =>
        retryDueCloses(db, container.cradle.bridgeOf)
    );
}, env.CLOSE_RETRY_MS);
// A timer scan, not a queued job: a crash before any publish is still found.
const sweep = setInterval(() => {
    reloadJob("payouts_sweep", () =>
        sweepWithdrawing(db, firmHolder.current, container.cradle.bridgeOf)
    );
}, 60_000);
onShutdown(async () => {
    clearInterval(reconcile);
    // Stop pulling, finish the current run (its event included), then close.
    clearInterval(closeRetry);
    clearInterval(sweep);
    await worker.stop();
    await nc.drain();
    await unlisten();
    await pool.end();
    log.info("worker stopped");
});
