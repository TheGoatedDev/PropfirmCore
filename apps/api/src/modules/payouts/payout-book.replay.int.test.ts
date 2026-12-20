// Replays every Quint ITF trace of packages/specs/payout-book.qnt against the real
// payout and ingest services on Postgres. Turbo runs `^traces` first, so the
// files match the current spec. The test plays the broker (a bridge that drops
// repeated keys and keeps its own equity), the provider and the clock; the
// services play themselves.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { FirmConfig } from "@propfirmcore/contracts/firm";
import { payments, tradingAccounts } from "@propfirmcore/db";
import { applyPayout } from "@propfirmcore/domain";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, test as it } from "vitest";
import type { Bridge } from "@/modules/brokers/index.ts";
import { ingestSnapshot } from "@/modules/ingest/application/settle-ingest.ts";
import { payoutsFixture } from "@/modules/payouts/application/payouts.fixture.ts";
import { makePayouts } from "@/modules/payouts/application/payouts.service.ts";

const TRACES = join(process.cwd(), "../../packages/specs/traces");
const UNIT = 10; // one spec unit of money
const PRODUCT = "50k-freeze";

type Itf =
    | { "#bigint": string }
    | { "#map": [Itf, Itf][] }
    | string
    | boolean
    | Record<string, unknown>;
const int = (v: Itf) => Number((v as { "#bigint": string })["#bigint"]);
const map = (v: Itf) => (v as { "#map": [Itf, Itf][] })["#map"];
const vars = (s: Record<string, Itf>) =>
    Object.fromEntries(
        Object.entries(s).map(([k, v]) => [k.split("::").at(-1), v])
    );
const pick = (s: Record<string, Itf>, name: string) =>
    int(
        (s["mbt::nondetPicks"] as Record<string, { value: Itf }>)[name]
            ?.value as Itf
    );
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const f = payoutsFixture();
// The spec's split is 1/2, exact in floating point.
const firm: FirmConfig = {
    ...f.firm,
    products: f.firm.products.map((p) =>
        p.id === PRODUCT && p.payout
            ? { ...p, payout: { ...p.payout, split: 0.5 } }
            : p
    ),
};

// The broker: applies a keyed money move once, and tracks freeze.
const broker = { equity: 0, frozen: false, keys: new Set<string>() };
let depositDelay = 0;
// The spec's approve only commits `withdrawing`: fail the withdraw before it lands.
let refuseWithdraw = false;
const bridge: Bridge = {
    closePosition: () => Promise.resolve(),
    provision: () => Promise.resolve({ login: "l", password: "p" }),
    withdraw: (account, amount, key = crypto.randomUUID()) => {
        if (refuseWithdraw) {
            return Promise.reject(new Error("refused before landing"));
        }
        if (!broker.keys.has(key)) {
            broker.keys.add(key);
            broker.equity -= amount;
        }
        return Promise.resolve(applyPayout(account, amount));
    },
    deposit: async (account, amount, key = crypto.randomUUID()) => {
        if (!broker.keys.has(key)) {
            broker.keys.add(key);
            broker.equity += amount;
        }
        await sleep(depositDelay);
        return applyPayout(account, -amount);
    },
    freeze: () => {
        broker.frozen = true;
        return Promise.resolve();
    },
    unfreeze: () => {
        broker.frozen = false;
        return Promise.resolve();
    },
};
const bridgeOf = () => bridge;
const service = makePayouts({ db: f.db, firm, bridgeOf, dataKey: null });

afterAll(() => f.close());

const files = readdirSync(TRACES).filter(
    (file) => file.startsWith("payout-book_") && file.endsWith(".itf.json")
);

describe("payout spec conformance", () => {
    it("traces exist", () => expect(files.length).toBeGreaterThan(0));

    it.each(files)("%s", { timeout: 60_000 }, async (file) => {
        const { states } = JSON.parse(readFileSync(join(TRACES, file), "utf8"));
        const first = vars(states[0]);
        const t = await f.funded(PRODUCT, int(first.book) * UNIT);
        const start = t.account.startBalance;
        broker.equity = t.account.equity;
        broker.frozen = false;
        broker.keys.clear();
        const ids = new Map<number, string>(); // spec payout id -> real id
        const snaps = new Map<
            number,
            { externalId: string; ts: string; equity: number }
        >();
        let inFlight: PromiseLike<unknown>[] = [];
        const account = async () => {
            const a = await f.accountRow(t.account.id);
            if (!a) {
                throw new Error("account gone");
            }
            return a;
        };
        const real = (i: number) => {
            const id = ids.get(i);
            if (!id) {
                throw new Error(`payout ${i} was never requested`);
            }
            return id;
        };

        for (const raw of states.slice(1)) {
            const s = vars(raw);
            const action = s.actionTaken as string;
            // Real time stands in for the spec clock: keep every step strictly later.
            // biome-ignore lint/performance/noAwaitInLoops: a trace is a sequence of steps
            await sleep(3);

            switch (action) {
                case "request": {
                    const res = await service.request({
                        userId: t.userId,
                        tradingAccountId: t.account.id,
                        amount: pick(raw, "a") * UNIT,
                    });
                    if (res.isOk()) {
                        ids.set(pick(raw, "i"), res.value.payout.id);
                    }
                    break;
                }
                case "approve":
                    refuseWithdraw = true;
                    await service.approve(real(pick(raw, "i")));
                    refuseWithdraw = false;
                    break;
                case "finish":
                    await service.approve(real(pick(raw, "i")));
                    break;
                case "approveLostCommit": {
                    const id = real(pick(raw, "i"));
                    const p = await f.payout(id);
                    await bridge.withdraw(
                        await account(),
                        p?.amount ?? 0,
                        `payout-${id}-withdraw`
                    );
                    break;
                }
                case "rejectPending":
                case "rejectWithdrawing":
                    await service.reject(real(pick(raw, "i")));
                    break;
                case "rejectBegin":
                    // Hold the payout lock inside the deposit, so mark-paid queues on it.
                    depositDelay = 150;
                    inFlight.push(
                        (async () =>
                            await service.reject(real(pick(raw, "i"))))()
                    );
                    await sleep(50);
                    break;
                case "rejectEnd":
                    await Promise.all(inFlight);
                    inFlight = [];
                    depositDelay = 0;
                    break;
                case "markPaid": {
                    const id = ids.get(pick(raw, "i"));
                    if (!id) {
                        break; // never requested: nothing to mark
                    }
                    if (inFlight.length) {
                        inFlight.push(
                            (async () => await service.markPaid(id))()
                        );
                        await sleep(20);
                    } else {
                        await service.markPaid(id);
                    }
                    break;
                }
                case "trade":
                    broker.equity += pick(raw, "d") * UNIT;
                    break;
                case "takeSnapshot":
                    snaps.set(int(vars(raw).clock) - 1, {
                        externalId: `replay-${crypto.randomUUID()}`,
                        ts: new Date().toISOString(),
                        equity: broker.equity,
                    });
                    break;
                case "deliver": {
                    const snap = snaps.get(pick(raw, "at"));
                    if (!snap) {
                        throw new Error("delivered a snapshot never taken");
                    }
                    (
                        await ingestSnapshot(
                            f.db,
                            firm,
                            bridgeOf,
                            t.account.id,
                            {
                                ...snap,
                                balance: snap.equity,
                                positions: [],
                            }
                        )
                    )._unsafeUnwrap();
                    break;
                }
                case "dispute":
                case "disputeWon":
                    await f.db
                        .update(payments)
                        .set({
                            status: action === "dispute" ? "disputed" : "paid",
                        })
                        .where(eq(payments.id, t.paymentId));
                    break;
                case "failAccount":
                    await f.db
                        .update(tradingAccounts)
                        .set({ status: "failed" })
                        .where(eq(tradingAccounts.id, t.account.id));
                    break;
                default:
                    throw new Error(`unknown action ${action}`);
            }

            if (int(s.locked) !== 0) {
                continue; // mid-reject: the real state is not committed yet
            }
            const at = `state ${raw["#meta"].index} after ${action}`;
            const statuses = await Promise.all(
                map(s.status).map(async ([k, v]) => {
                    const id = ids.get(int(k));
                    return [
                        int(k),
                        id ? (await f.payout(id))?.status : "none",
                        v,
                    ];
                })
            );
            for (const [k, got, want] of statuses) {
                expect(got, `${at}: payout ${k}`).toBe(want);
            }
            expect((await account()).equity - start, at).toBe(
                int(s.book) * UNIT
            );
            expect(broker.equity - start, at).toBe(int(s.broker) * UNIT);
            expect(broker.frozen, at).toBe(s.frozen);
        }
        // A trace may end mid-reject: let it finish before the next trace.
        await Promise.all(inFlight);
        depositDelay = 0;
    });
});
