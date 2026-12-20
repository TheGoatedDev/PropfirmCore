// Replays packages/specs/bridge.qnt traces against the core: bridge messages go
// through the real webhook delivery (retries, ids), and breach closes through the
// real settle and close outbox on Postgres. The test plays the bridge and MT5 the
// way the spec's `fixed` module does: it looks in MT5 before it acts.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type { Snapshot } from "@propfirmcore/contracts/ingest";
import type { TradingAccount } from "@propfirmcore/contracts/trading-accounts";
import {
    pendingCloses,
    tradingAccountFromRow,
    tradingAccounts,
} from "@propfirmcore/db";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import type { BridgeOf } from "@/modules/brokers/index.ts";
import { createWebhookBridge } from "@/modules/brokers/infrastructure/webhook-bridge.ts";
import { makeCheckout } from "@/modules/checkout/application/checkout.service.ts";
import { lifecycleFixture } from "@/modules/checkout/application/lifecycle.fixture.ts";
import { retryDueCloses } from "./application/pending-closes.ts";
import { ingestSnapshot } from "./application/settle-ingest.ts";

const TRACES = join(process.cwd(), "../../packages/specs/traces");
const files = readdirSync(TRACES).filter(
    (file) => file.startsWith("bridge_") && file.endsWith(".itf.json")
);

type Itf = unknown;
const int = (v: Itf) => Number((v as { "#bigint": string })["#bigint"]);
const ints = (v: Itf) =>
    (v as { "#set": Itf[] })["#set"].map(int).sort((a, b) => a - b);
const intMap = (v: Itf) =>
    Object.fromEntries(
        (v as { "#map": [Itf, Itf][] })["#map"].map(([k, n]) => [
            int(k),
            int(n),
        ])
    );
const vars = (s: Record<string, Itf>) =>
    Object.fromEntries(
        Object.entries(s).map(([k, v]) => [k.split("::").at(-1), v])
    );

// Same ids as KIND in bridge.qnt.
const KIND: Record<number, string> = {
    1: "provision",
    2: "withdraw",
    3: "deposit",
    4: "freeze",
    5: "unfreeze",
};
const START_BALANCE = 100;
const AMOUNT = 10;

const f = lifecycleFixture();
afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});
afterAll(() => f.close());

const firm: FirmConfig = structuredClone(f.firm);
for (const phase of firm.products.find((p) => p.id === "50k")?.phases ?? []) {
    phase.ruleset.maxLot = { qty: 1, onBreach: "warn", closeTrade: true };
}

async function newAccount(): Promise<TradingAccount> {
    const { id } = await f.payment();
    const done = await makeCheckout({
        db: f.db,
        firm,
        bridgeOf: f.bridgeOf,
        brand: firm.brands[0],
        host: null,
    }).complete(id);
    done._unsafeUnwrap();
    const { account } = await f.state(id);
    if (!account) {
        throw new Error("no account");
    }
    return account;
}

/** MT5 plus a bridge that looks before it acts, keyed by the webhook id. */
function fakeMt5() {
    return {
        users: 0,
        password: 0,
        balance: 0,
        deals: new Set<string>(),
        tradeDisabled: false,
        open: new Set<number>(),
        breached: new Set<number>(),
        applied: new Map<string, number>(),
    };
}

interface Pick {
    lost: boolean;
    reached: boolean;
}

describe("bridge spec conformance (core)", () => {
    it("traces exist", () => expect(files.length).toBeGreaterThan(0));

    it.each(files)("%s", async (file) => {
        const { states } = JSON.parse(readFileSync(join(TRACES, file), "utf8"));
        const account = await newAccount();
        const mt5 = fakeMt5();
        let current = 0;
        let queued: Pick[] = [];
        const acked = new Set<number>();
        let corePassword = 0;

        // The bridge's side of one webhook attempt.
        const fetchStub = vi.fn((_url: string, init: RequestInit) => {
            const pick = queued.shift();
            if (!pick) {
                throw new Error("more attempts than the trace");
            }
            if (!pick.reached) {
                return Promise.reject(new TypeError("fetch failed"));
            }
            const id = (init.headers as Record<string, string | undefined>)[
                "webhook-id"
            ];
            const { type } = JSON.parse(init.body as string) as {
                type: string;
            };
            let body: string | null = null;
            if (type === "account.provisioned") {
                if (mt5.users === 0) {
                    mt5.users = 1;
                    mt5.balance = START_BALANCE;
                }
                mt5.password += 1;
                body = JSON.stringify({
                    login: "l",
                    password: String(mt5.password),
                });
            } else if (
                type === "account.withdrawn" ||
                type === "account.deposited"
            ) {
                if (id && !mt5.deals.has(id)) {
                    mt5.deals.add(id);
                    mt5.balance +=
                        type === "account.withdrawn" ? -AMOUNT : AMOUNT;
                    mt5.applied.set(id, (mt5.applied.get(id) ?? 0) + 1);
                }
            } else if (type === "account.frozen") {
                mt5.tradeDisabled = true;
            } else if (type === "account.unfrozen") {
                mt5.tradeDisabled = false;
            }
            if (pick.lost) {
                return Promise.reject(new TypeError("response lost"));
            }
            return Promise.resolve(
                new Response(body, { status: body ? 200 : 204 })
            );
        });

        // One core call: the webhook delivery with its own retries and backoff.
        async function coreCall(m: number): Promise<void> {
            vi.useFakeTimers({ toFake: ["setTimeout"] });
            vi.stubGlobal("fetch", fetchStub);
            const bridge = createWebhookBridge({
                url: "http://bridge/",
                brokerId: "mt5",
            });
            const op = `op-${m}`;
            const calls: Record<string, () => Promise<unknown>> = {
                provision: () =>
                    bridge.provision(account, 50_000).then((r) => {
                        corePassword = Number(r.password);
                    }),
                withdraw: () => bridge.withdraw(account, AMOUNT, op),
                deposit: () => bridge.deposit(account, AMOUNT, op),
                freeze: () => bridge.freeze(account),
                unfreeze: () => bridge.unfreeze(account),
            };
            const call =
                calls[KIND[m] ?? ""]?.() ??
                Promise.reject(new Error("unknown kind"));
            const done = call.then(
                () => true,
                () => false
            );
            await vi.runAllTimersAsync();
            if (await done) {
                acked.add(m);
            }
            if (queued.length > 0) {
                throw new Error("attempts left over");
            }
            vi.useRealTimers();
            vi.unstubAllGlobals();
        }

        // Settles a snapshot of MT5's open positions; breached ones are over maxLot.
        // Any close the settle tries at once finds the bridge unreachable.
        const unreachable = (() => ({
            closePosition: () => Promise.reject(new Error("not this step")),
        })) as unknown as BridgeOf;
        async function settle() {
            const ts = new Date().toISOString();
            const snap: Snapshot = {
                externalId: `replay-${crypto.randomUUID()}`,
                equity: 50_000,
                balance: 50_000,
                ts,
                positions: [...mt5.open].map((p) => ({
                    id: `p${p}`,
                    symbol: "EURUSD",
                    class: "fx" as const,
                    qty: mt5.breached.has(p) ? 2 : 0.5,
                    avgPrice: 1.1,
                    openedAt: ts,
                    closedAt: null,
                })),
            };
            const res = await ingestSnapshot(
                f.db,
                firm,
                unreachable,
                account.id,
                snap
            );
            res._unsafeUnwrap();
        }

        for (const raw of states.slice(1)) {
            const s = vars(raw);
            const action = s.actionTaken as string;
            const picks = s.nondetPicks as Record<
                "m" | "p" | "reached" | "lost",
                { value: Itf }
            >;
            const m = () => int(picks.m.value);
            const p = () => int(picks.p.value);
            const pick = () => ({
                reached: picks.reached.value as boolean,
                lost: picks.lost.value as boolean,
            });

            switch (action) {
                case "coreSends":
                case "coreResends":
                    current = m();
                    queued = [];
                    break;
                case "attempt":
                    queued.push(pick());
                    if (int(s.current) === 0) {
                        // biome-ignore lint/performance/noAwaitInLoops: a trace is a sequence of steps
                        await coreCall(current);
                        current = 0;
                    }
                    break;
                case "traderOpens":
                    mt5.open.add(p());
                    await settle();
                    break;
                case "traderCloses":
                    mt5.open.delete(p());
                    await settle();
                    break;
                case "breach":
                    mt5.breached.add(p());
                    await settle();
                    break;
                case "sendClose": {
                    const target = p();
                    const { reached, lost } = pick();
                    const bridgeOf = (() => ({
                        closePosition: (_a: unknown, positionId: string) => {
                            if (positionId !== `p${target}` || !reached) {
                                return Promise.reject(new Error("unreached"));
                            }
                            mt5.open.delete(target);
                            return lost
                                ? Promise.reject(new Error("response lost"))
                                : Promise.resolve();
                        },
                    })) as unknown as BridgeOf;
                    const far = new Date(Date.now() + 24 * 60 * 60 * 1000);
                    await retryDueCloses(f.db, bridgeOf, far);
                    break;
                }
                case "bridgeRestarts":
                    break;
                default:
                    throw new Error(`unknown action ${action}`);
            }

            const at = `state ${(raw as { "#meta": { index: number } })["#meta"].index} after ${action}`;
            // Mid-message, the core has not finished the call; compare between calls.
            const spec = {
                acked: ints(s.acked),
                corePassword: int(s.corePassword),
                balance: int(s.mt5Balance),
                tradeDisabled: s.mt5TradeDisabled,
                applied: [2, 3].map((n) => intMap(s.applied)[n]),
            };
            const real = {
                acked: [...acked].sort(),
                corePassword,
                balance: mt5.balance,
                tradeDisabled: mt5.tradeDisabled,
                applied: [2, 3].map((n) => mt5.applied.get(`msg_op-${n}`) ?? 0),
            };
            expect(current === 0 ? real : spec, at).toEqual(spec);
            expect([...mt5.open].sort(), at).toEqual(ints(s.mt5Open));
            const rows = await f.db
                .select({ positionId: pendingCloses.positionId })
                .from(pendingCloses)
                .where(eq(pendingCloses.tradingAccountId, account.id));
            expect(
                rows.map((r) => Number(r.positionId.slice(1))).sort(),
                at
            ).toEqual(ints(s.outbox));
        }
        const [row] = await f.db
            .select()
            .from(tradingAccounts)
            .where(eq(tradingAccounts.id, account.id));
        expect(row && tradingAccountFromRow(row).status).not.toBe("failed");
    });
});
