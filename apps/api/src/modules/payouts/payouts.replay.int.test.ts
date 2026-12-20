// Replays every Quint ITF trace of packages/specs/payouts.qnt against the real
// payout services on Postgres. The test plays the rail (a spec adapter that
// holds each attempt's outcome) and the admin; the services play themselves.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { FirmConfig } from "@propfirmcore/contracts/firm";
import { createDb, payouts, tradingAccounts } from "@propfirmcore/db";
import { eq } from "drizzle-orm";
import { okAsync } from "neverthrow";
import { afterAll, describe, expect, inject, test as it } from "vitest";
import type { BridgeOf } from "@/modules/brokers/index.ts";
import { loopbackBridge } from "@/modules/brokers/infrastructure/loopback-bridge.ts";
import { defaultFirmPath, loadFirmFromPath } from "@/modules/firm/index.ts";
import { makePayouts } from "@/modules/payouts/application/payouts.service.ts";
import type { PayoutRailAdapter } from "@/modules/payouts/domain/payout-rail.port.ts";
import { attemptKey } from "@/modules/payouts/domain/payout-rail.port.ts";
import { putRailSecret } from "@/modules/payouts/infrastructure/rail-credentials.ts";
import { railAdapters } from "@/modules/payouts/infrastructure/rails/index.ts";
import {
    seedPendingPayout,
    TEST_DATA_KEY,
} from "@/modules/payouts/rail-payout.fixture.ts";
import { createDataKey } from "@/shared/data-key.ts";

const TRACES = join(process.cwd(), "../../packages/specs/traces");
// Same webhook secret as payout-rails.int.test.ts: both write the one row.
const SIGNING_SECRET = "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw";
const AMOUNT = 100;

type Itf = { "#bigint": string } | Record<string, unknown>;
const int = (v: Itf) => Number((v as { "#bigint": string })["#bigint"]);
const vars = (s: Record<string, Itf>) =>
    Object.fromEntries(
        Object.entries(s).map(([k, v]) => [k.split("::").at(-1), v])
    );

const { db, pool } = createDb(inject("databaseUrl"));
const dataKey = createDataKey(TEST_DATA_KEY);
const base = loadFirmFromPath(defaultFirmPath());
const firm: FirmConfig = {
    ...base,
    modules: { ...base.modules, kyc: { ...base.modules.kyc, enabled: false } },
    payout: {
        ...base.payout,
        rails: { bank: "webhook" },
        webhookUrl: "https://rail.invalid/payouts",
    },
};
const bridgeOf = (() => loopbackBridge) as unknown as BridgeOf;
const service = makePayouts({ db, firm, bridgeOf, dataKey });

// The rail: what each attempt key settled to. Send only records it.
const settled = new Map<string, "inflight" | "sent" | "failed">();
const real = railAdapters.webhook;
const specRail: PayoutRailAdapter = {
    id: "webhook",
    parseWebhook: () => {
        throw new Error("not used by the replay");
    },
    send: ({ key }) => {
        settled.set(key, "inflight");
        return okAsync({ ref: `ref-${key}` });
    },
    status: () => {
        throw new Error("not used by the replay");
    },
};
railAdapters.webhook = specRail;

afterAll(async () => {
    railAdapters.webhook = real;
    await pool.end();
});

const files = readdirSync(TRACES).filter(
    (file) => file.startsWith("payouts_") && file.endsWith(".itf.json")
);

async function state(id: string, accountId: string, start: number) {
    const [p] = await db.select().from(payouts).where(eq(payouts.id, id));
    const [a] = await db
        .select({ equity: tradingAccounts.equity })
        .from(tradingAccounts)
        .where(eq(tradingAccounts.id, accountId));
    return {
        status: p?.status,
        attempt: p?.attempt,
        debits: Math.round(((start - (a?.equity ?? 0)) / AMOUNT) * 1000) / 1000,
    };
}

describe("payouts spec conformance", () => {
    it("traces exist", () => expect(files.length).toBeGreaterThan(0));

    it.each(files)("%s", async (file) => {
        await putRailSecret(db, dataKey, "webhook", {
            signingSecret: SIGNING_SECRET,
        });
        const { states } = JSON.parse(readFileSync(join(TRACES, file), "utf8"));
        const { id, accountId, start } = await seedPendingPayout(
            db,
            dataKey,
            firm,
            AMOUNT
        );
        let n = 0;

        for (const raw of states.slice(1)) {
            const s = vars(raw);
            const action = s.actionTaken as unknown as string;
            const picks = s.nondetPicks as Record<string, { value: Itf }>;

            switch (action) {
                case "approve":
                    // biome-ignore lint/performance/noAwaitInLoops: a trace is a sequence of steps
                    (await service.approve(id))._unsafeUnwrap();
                    break;
                case "reject":
                    (await service.reject(id))._unsafeUnwrap();
                    break;
                case "pay":
                    (await service.markPaid(id))._unsafeUnwrap();
                    break;
                case "settle": {
                    const o = picks.o.value as unknown as "sent" | "failed";
                    settled.set(attemptKey(id, int(picks.a.value)), o);
                    break;
                }
                case "report": {
                    const key = attemptKey(id, int(picks.a.value));
                    const outcome = settled.get(key);
                    if (!(outcome === "sent" || outcome === "failed")) {
                        throw new Error(`report of unsettled ${key}`);
                    }
                    n += 1;
                    await service.railReport("webhook", {
                        eventId: `${key}:${n}`,
                        key,
                        outcome,
                    });
                    break;
                }
                default:
                    throw new Error(`unknown action ${action}`);
            }

            const at = `state ${raw["#meta"].index} after ${action}`;
            const got = await state(id, accountId, start);
            expect(got.status, at).toBe(s.status);
            expect(got.attempt, at).toBe(int(s.attempt));
            expect(got.debits, at).toBe(int(s.debits));
        }
    });
});
