import { payments, tradingAccounts } from "@propfirmcore/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, test as it } from "vitest";
import { ingestSnapshot } from "@/modules/ingest/application/settle-ingest.ts";
import { payoutsFixture } from "./payouts.fixture.ts";
import { makePayouts } from "./payouts.service.ts";
import { sweepWithdrawing } from "./sweep-withdrawing.ts";

const f = payoutsFixture();
const service = makePayouts({
    db: f.db,
    firm: f.firm,
    bridgeOf: f.bridgeOf,
    dataKey: null,
});

beforeEach(() => {
    f.calls.length = 0;
    f.landThenFail.clear();
    for (const k of Object.keys(f.delay)) {
        Reflect.deleteProperty(f.delay, k);
    }
});

afterAll(() => f.close());
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function requested(productId = "50k", amount = 1000) {
    const t = await f.funded(productId);
    const r = await service.request({
        userId: t.userId,
        tradingAccountId: t.account.id,
        amount,
    });
    return { ...t, payoutId: r._unsafeUnwrap().payout.id };
}

describe("payout guards", () => {
    it("mark paid racing a reject of an approved payout never pays the deposited money", async () => {
        const t = await requested();
        (await service.approve(t.payoutId))._unsafeUnwrap();
        f.delay.deposit = 300;

        const rejecting = service.reject(t.payoutId);
        await sleep(100); // reject holds the payout lock inside the deposit
        const paying = service.markPaid(t.payoutId);
        const [rejected, paid] = await Promise.all([rejecting, paying]);

        expect(rejected.isOk()).toBe(true);
        expect(paid.isErr()).toBe(true);
        expect((await f.payout(t.payoutId))?.status).toBe("rejected");
    });

    it("approve refuses while the account's payment is disputed", async () => {
        const t = await requested();
        await f.db
            .update(payments)
            .set({ status: "disputed" })
            .where(eq(payments.id, t.paymentId));

        const res = await service.approve(t.payoutId);

        expect(res._unsafeUnwrapErr()).toBe("payment_disputed");
        expect(f.calls.filter((c) => c.op === "withdraw")).toHaveLength(0);
    });

    it("approve refuses once the account has failed", async () => {
        const t = await requested();
        await f.db
            .update(tradingAccounts)
            .set({ status: "failed" })
            .where(eq(tradingAccounts.id, t.account.id));

        const res = await service.approve(t.payoutId);

        expect(res._unsafeUnwrapErr()).toBe("not_funded");
        expect(f.calls.filter((c) => c.op === "withdraw")).toHaveLength(0);
    });

    it("withdraw and deposit carry a key stable per payout, so a broker can drop repeats", async () => {
        const t = await requested();
        (await service.approve(t.payoutId))._unsafeUnwrap();
        (await service.reject(t.payoutId))._unsafeUnwrap();

        const [w, d] = f.calls.filter(
            (c) => c.op === "withdraw" || c.op === "deposit"
        );
        expect(w?.key).toBe(`payout-${t.payoutId}-withdraw`);
        expect(d?.key).toBe(`payout-${t.payoutId}-deposit`);
    });

    it("rejecting one of two pending freeze payouts keeps the broker frozen", async () => {
        const t = await f.funded("50k-freeze");
        const a = await service.request({
            userId: t.userId,
            tradingAccountId: t.account.id,
            amount: 500,
        });
        await service.request({
            userId: t.userId,
            tradingAccountId: t.account.id,
            amount: 500,
        });
        f.calls.length = 0;

        (await service.reject(a._unsafeUnwrap().payout.id))._unsafeUnwrap();

        expect(f.calls.filter((c) => c.op === "unfreeze")).toHaveLength(0);
    });

    it("approving one of two pending freeze payouts keeps the broker frozen", async () => {
        const t = await f.funded("50k-freeze");
        const a = await service.request({
            userId: t.userId,
            tradingAccountId: t.account.id,
            amount: 500,
        });
        await service.request({
            userId: t.userId,
            tradingAccountId: t.account.id,
            amount: 500,
        });
        f.calls.length = 0;

        (await service.approve(a._unsafeUnwrap().payout.id))._unsafeUnwrap();

        expect(f.calls.filter((c) => c.op === "unfreeze")).toHaveLength(0);
    });

    it("a snapshot taken before the withdraw, delivered after approve, does not undo the debit", async () => {
        const t = await requested();
        const before = new Date().toISOString();
        await sleep(5);
        (await service.approve(t.payoutId))._unsafeUnwrap();
        const debited = (await f.accountRow(t.account.id))?.equity;

        await ingestSnapshot(f.db, f.firm, f.bridgeOf, t.account.id, {
            externalId: `pre-${t.payoutId}`,
            equity: t.account.equity,
            balance: t.account.equity,
            ts: before,
            positions: [],
        });

        expect((await f.accountRow(t.account.id))?.equity).toBe(debited);
    });
    it("a withdraw that lands but does not commit leaves the payout withdrawing", async () => {
        const t = await requested("50k", 4000);
        f.landThenFail.add("withdraw");

        const res = await service.approve(t.payoutId);

        expect(res._unsafeUnwrapErr()).toBe("bridge_failed");
        expect((await f.payout(t.payoutId))?.status).toBe("withdrawing");
    });

    it("approving a withdrawing payout resends the same withdraw even when no longer covered", async () => {
        const t = await requested("50k", 4000);
        f.landThenFail.add("withdraw");
        await service.approve(t.payoutId);
        // The broker's net snapshot: 4000 already left, so 4000 is not covered any more.
        await ingestSnapshot(f.db, f.firm, f.bridgeOf, t.account.id, {
            externalId: `net-${t.payoutId}`,
            equity: t.account.equity - 4000,
            balance: t.account.equity - 4000,
            ts: new Date().toISOString(),
            positions: [],
        });

        const res = await service.approve(t.payoutId);

        expect(res.isOk()).toBe(true);
        expect((await f.payout(t.payoutId))?.status).toBe("approved");
        const keys = f.calls
            .filter((c) => c.op === "withdraw")
            .map((c) => c.key);
        expect(keys).toEqual([
            `payout-${t.payoutId}-withdraw`,
            `payout-${t.payoutId}-withdraw`,
        ]);
    });

    it("rejecting a withdrawing payout resends the withdraw, then deposits it back", async () => {
        const t = await requested("50k", 1000);
        f.landThenFail.add("withdraw");
        await service.approve(t.payoutId);
        f.calls.length = 0;

        const res = await service.reject(t.payoutId);

        expect(res.isOk()).toBe(true);
        expect((await f.payout(t.payoutId))?.status).toBe("rejected");
        expect(f.calls.map((c) => [c.op, c.key])).toEqual([
            ["withdraw", `payout-${t.payoutId}-withdraw`],
            ["deposit", `payout-${t.payoutId}-deposit`],
        ]);
        expect((await f.accountRow(t.account.id))?.equity).toBe(
            t.account.equity
        );
    });

    it("the sweeper finishes a payout left withdrawing", async () => {
        const t = await requested("50k", 1000);
        f.landThenFail.add("withdraw");
        await service.approve(t.payoutId);

        const swept = await sweepWithdrawing(f.db, f.firm, f.bridgeOf);

        expect(swept).toBeGreaterThanOrEqual(1);
        expect((await f.payout(t.payoutId))?.status).toBe("approved");
        expect((await f.accountRow(t.account.id))?.equity).toBe(
            t.account.equity - 1000
        );
    });
});
