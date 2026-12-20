import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type { Snapshot } from "@propfirmcore/contracts/ingest";
import { pendingCloses } from "@propfirmcore/db";
import { eq } from "drizzle-orm";
import { afterAll, expect, it as test } from "vitest";
import type { BridgeOf } from "@/modules/brokers/index.ts";
import { makeCheckout } from "@/modules/checkout/application/checkout.service.ts";
import { lifecycleFixture } from "@/modules/checkout/application/lifecycle.fixture.ts";
import { closeBackoffMs, retryDueCloses } from "./pending-closes.ts";
import { ingestSnapshot } from "./settle-ingest.ts";

const f = lifecycleFixture();
afterAll(() => f.close());

// The example firm with a maxLot rule that closes the trade.
const firm: FirmConfig = structuredClone(f.firm);
for (const phase of firm.products.find((p) => p.id === "50k")?.phases ?? []) {
    phase.ruleset.maxLot = { qty: 1, onBreach: "warn", closeTrade: true };
}

async function account(): Promise<string> {
    const { id } = await f.payment();
    const checkout = makeCheckout({
        db: f.db,
        firm,
        bridgeOf: f.bridgeOf,
        brand: firm.brands[0],
        host: null,
    });
    const done = await checkout.complete(id);
    if (done.isErr()) {
        throw new Error(String(done.error));
    }
    const { account: a } = await f.state(id);
    if (!a) {
        throw new Error("no account");
    }
    return a.id;
}

function bigPosition(externalId: string): Snapshot {
    const ts = new Date().toISOString();
    return {
        externalId,
        equity: 50_000,
        balance: 50_000,
        ts,
        positions: [
            {
                id: "p1",
                symbol: "EURUSD",
                class: "fx",
                qty: 2,
                avgPrice: 1.1,
                openedAt: ts,
                closedAt: null,
            },
        ],
    };
}

/** A bridge whose first `failures` closes for account `id` throw. */
function flakyBridge(id: string, failures: number) {
    const calls: string[] = [];
    const bridgeOf = (() => ({
        closePosition: (a: { id: string }, positionId: string) => {
            // The worker sweeps every account: rows other tests left stay pending.
            if (a.id !== id) {
                return Promise.reject(new Error("not this test's account"));
            }
            calls.push(positionId);
            if (calls.length <= failures) {
                return Promise.reject(new Error("bridge down"));
            }
            return Promise.resolve();
        },
    })) as unknown as BridgeOf;
    return { calls, bridgeOf };
}

test("retries a close that failed after the settle committed", async () => {
    const id = await account();
    const { calls, bridgeOf } = flakyBridge(id, 1);
    const snap = bigPosition(`outbox-${crypto.randomUUID()}`);

    // A failed delivery throws so NATS redelivers it.
    const deliver = async () => {
        try {
            await ingestSnapshot(f.db, firm, bridgeOf, id, snap);
        } catch {
            // redelivered below
        }
    };
    // First delivery: the settle commits, the close fails.
    await deliver();
    // NATS redelivers the same message.
    await deliver();

    expect(calls).toEqual(["p1", "p1"]);
});

async function pending(id: string) {
    return await f.db
        .select()
        .from(pendingCloses)
        .where(eq(pendingCloses.tradingAccountId, id));
}

test("the worker retries a close after its backoff, with no new message", async () => {
    const id = await account();
    const { calls, bridgeOf } = flakyBridge(id, 2);
    await ingestSnapshot(
        f.db,
        firm,
        bridgeOf,
        id,
        bigPosition(`outbox-${crypto.randomUUID()}`)
    );
    expect(calls).toEqual(["p1"]);
    expect(await pending(id)).toMatchObject([
        { positionId: "p1", attempts: 1 },
    ]);

    // Not due yet: nothing is sent.
    await retryDueCloses(f.db, bridgeOf, new Date());
    expect(calls).toHaveLength(1);

    // Due, fails again: the backoff grows.
    const later = new Date(Date.now() + closeBackoffMs(1) + 1);
    await retryDueCloses(f.db, bridgeOf, later);
    expect(calls).toHaveLength(2);
    expect(await pending(id)).toMatchObject([{ attempts: 2 }]);

    // Due again, succeeds: the row goes.
    await retryDueCloses(
        f.db,
        bridgeOf,
        new Date(Date.now() + closeBackoffMs(2) + 1)
    );
    expect(calls).toEqual(["p1", "p1", "p1"]);
    expect(await pending(id)).toEqual([]);
});

test("a confirmed close leaves no pending row", async () => {
    const id = await account();
    const { calls, bridgeOf } = flakyBridge(id, 0);
    await ingestSnapshot(
        f.db,
        firm,
        bridgeOf,
        id,
        bigPosition(`outbox-${crypto.randomUUID()}`)
    );
    expect(calls).toEqual(["p1"]);
    expect(await pending(id)).toEqual([]);
});

test("backoff doubles from 5s and stops at 10 minutes", () => {
    expect([1, 2, 3, 20].map(closeBackoffMs)).toEqual([
        5000, 10_000, 20_000, 600_000,
    ]);
});
