import { payouts } from "@propfirmcore/db";
import { afterAll, describe, expect, it } from "vitest";
import { requestPayout } from "@/modules/payouts/application/request-payout.ts";
import { applyPaymentEvent } from "./apply-payment-event.ts";
import { lifecycleFixture } from "./lifecycle.fixture.ts";
import { refundPayment } from "./refund-payment.ts";

const f = lifecycleFixture();
afterAll(() => f.close());

const apply = (
    paymentId: string,
    type: Parameters<typeof applyPaymentEvent>[3]["type"],
    eventId?: string,
    provider = "manual"
) =>
    applyPaymentEvent(f.db, f.firm, f.bridgeOf, {
        paymentId,
        provider,
        type,
        eventId,
    });

describe("applyPaymentEvent", () => {
    it("pays once however often the event arrives, even concurrently", async () => {
        const { id } = await f.payment();
        const before = f.provisions();
        const results = await Promise.all([
            apply(id, "paid", "e1"),
            apply(id, "paid", "e1"),
            apply(id, "paid", "e2"),
        ]);
        expect(results.every((r) => r.isOk())).toBe(true);
        expect(f.provisions() - before).toBe(1);
        expect(await f.state(id)).toMatchObject({
            status: "paid",
            accounts: 1,
        });
        expect(results.filter((r) => r._unsafeUnwrap().duplicate)).toHaveLength(
            1
        );
    });

    it("keeps a canceled payment canceled when a paid event arrives late", async () => {
        const { id } = await f.payment();
        await apply(id, "canceled", "x1");
        const late = await apply(id, "paid", "x2");
        expect(late.isOk()).toBe(true);
        expect(await f.state(id)).toMatchObject({
            status: "canceled",
            accounts: 0,
        });
    });

    it("ignores a retry of an event that arrived too early to apply", async () => {
        const { id } = await f.payment();
        await apply(id, "refunded", "r1");
        await apply(id, "paid", "r2");
        const retry = await apply(id, "refunded", "r1");
        expect(retry._unsafeUnwrap().duplicate).toBe(true);
        expect(await f.state(id)).toMatchObject({
            status: "paid",
            accountFailed: false,
        });
    });

    it("refuses an event for another provider's payment", async () => {
        const { id } = await f.payment("manual");
        const res = await apply(id, "paid", "p1", "stripe");
        expect(res._unsafeUnwrapErr()).toBe("not_found");
    });

    it("admin Complete on a canceled payment is a conflict", async () => {
        const { id } = await f.payment();
        await apply(id, "canceled");
        const res = await applyPaymentEvent(f.db, f.firm, f.bridgeOf, {
            paymentId: id,
            provider: "manual",
            type: "paid",
            strict: true,
        });
        expect(res._unsafeUnwrapErr()).toBe("not_pending");
    });

    it("a lost dispute charges back and fails the account; a won one restores paid", async () => {
        const lost = await f.payment();
        await apply(lost.id, "paid", "d1");
        await apply(lost.id, "disputed", "d2");
        expect((await f.state(lost.id)).status).toBe("disputed");
        await apply(lost.id, "dispute_lost", "d3");
        expect(await f.state(lost.id)).toMatchObject({
            status: "charged_back",
            accountFailed: true,
        });

        const won = await f.payment();
        await apply(won.id, "paid", "w1");
        await apply(won.id, "disputed", "w2");
        await apply(won.id, "dispute_won", "w3");
        expect(await f.state(won.id)).toMatchObject({
            status: "paid",
            accountFailed: false,
        });
        // The dispute event again must not reopen it.
        await apply(won.id, "disputed", "w2");
        expect((await f.state(won.id)).status).toBe("paid");
    });

    it("refuses a payout while the account's payment is disputed", async () => {
        const { id, userId } = await f.payment();
        await apply(id, "paid", "q1");
        await apply(id, "disputed", "q2");
        const { account } = await f.state(id);
        const res = await requestPayout(f.db, f.firm, f.bridgeOf, {
            userId,
            tradingAccountId: account?.id ?? "",
            amount: 1,
        });
        expect(res._unsafeUnwrapErr()).toBe("payment_disputed");
    });
});

describe("refundPayment", () => {
    it("refunds a manual eval payment at once and fails the account", async () => {
        const { id } = await f.payment();
        await apply(id, "paid");
        const res = await refundPayment(f.db, f.firm, f.bridgeOf, id);
        expect(res._unsafeUnwrap().requested).toBe(false);
        expect(await f.state(id)).toMatchObject({
            status: "refunded",
            accountFailed: true,
        });
    });

    it("refuses a funded account, one with payouts, and a disputed payment", async () => {
        const funded = await f.payment();
        await apply(funded.id, "paid");
        const { account } = await f.state(funded.id);
        const { tradingAccounts } = await import("@propfirmcore/db");
        const { eq } = await import("drizzle-orm");
        await f.db
            .update(tradingAccounts)
            .set({ phaseIndex: 1 })
            .where(eq(tradingAccounts.id, account?.id ?? ""));
        expect(
            (
                await refundPayment(f.db, f.firm, f.bridgeOf, funded.id)
            )._unsafeUnwrapErr()
        ).toBe("refund_not_allowed");

        const paidOut = await f.payment();
        await apply(paidOut.id, "paid");
        const s = await f.state(paidOut.id);
        await f.db.insert(payouts).values({
            userId: paidOut.userId,
            tradingAccountId: s.account?.id ?? "",
            amount: 1,
            currency: "USD",
            status: "pending",
        });
        expect(
            (
                await refundPayment(f.db, f.firm, f.bridgeOf, paidOut.id)
            )._unsafeUnwrapErr()
        ).toBe("refund_not_allowed");

        const disputed = await f.payment();
        await apply(disputed.id, "paid", "r1");
        await apply(disputed.id, "disputed", "r2");
        expect(
            (
                await refundPayment(f.db, f.firm, f.bridgeOf, disputed.id)
            )._unsafeUnwrapErr()
        ).toBe("refund_not_allowed");
    });
});
