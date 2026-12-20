import { afterAll, describe, expect, test as it } from "vitest";
import { payoutsFixture } from "@/modules/payouts/application/payouts.fixture.ts";
import { ingestSnapshot } from "./settle-ingest.ts";

const f = payoutsFixture();

afterAll(() => f.close());

function snapshot(ts: string, equity: number) {
    return {
        externalId: `so-${crypto.randomUUID()}`,
        equity,
        balance: equity,
        ts,
        positions: [],
    };
}

describe("snapshot order", () => {
    it("a redelivered older snapshot changes nothing", async () => {
        const { account } = await f.funded("50k", 1000);
        const settle = (ts: string, equity: number) =>
            ingestSnapshot(
                f.db,
                f.firm,
                f.bridgeOf,
                account.id,
                snapshot(ts, equity)
            );

        (await settle("2026-03-03T15:00:00.000Z", 51_000))._unsafeUnwrap();
        (await settle("2026-03-04T15:00:00.000Z", 51_200))._unsafeUnwrap();
        const before = await f.accountRow(account.id);

        // Same instant written without millis: still older than the last one.
        (await settle("2026-03-03T16:00:00Z", 49_000))._unsafeUnwrap();
        const after = await f.accountRow(account.id);

        expect(after?.equity).toBe(51_200);
        expect(after?.tradingDayKey).toBe(before?.tradingDayKey);
        expect(after?.dailyPnls).toEqual(before?.dailyPnls);
        expect(after?.dailyStartEquity).toBe(before?.dailyStartEquity);
    });
});
