// The Stripe adapter against stripe-mock, with webhooks signed as Stripe signs
// them. The service runs on the int Postgres with a Stripe Firm; the live
// Firm stays manual, so other int files are unaffected.
import { startStripeMock } from "@propfirmcore/test-utils/stripe-mock";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { makeCheckout } from "@/modules/checkout/application/checkout.service.ts";
import { lifecycleFixture } from "@/modules/checkout/application/lifecycle.fixture.ts";
import { checkoutSecrets } from "@/modules/checkout/infrastructure/checkout-credentials.ts";
import {
    stripeClient,
    stripeSettings,
} from "@/modules/checkout/infrastructure/stripe-checkout.ts";

const HTTPS = /^https:\/\//u;
const SESSION_ID = /^cs_/u;
const keys = { secretKey: "sk_test_123", webhookSecret: "whsec_test" };
const f = lifecycleFixture();
const firm = {
    ...f.firm,
    checkout: { provider: "stripe" as const, currency: "usd" },
};
const checkout = makeCheckout({
    db: f.db,
    firm,
    bridgeOf: f.bridgeOf,
    brand: firm.brands[0],
    host: null,
});
let mock: Awaited<ReturnType<typeof startStripeMock>> | undefined;

beforeAll(async () => {
    mock = await startStripeMock();
    stripeSettings.apiUrl = mock.url;
    stripeSettings.returnUrl = "http://trader.test";
    checkoutSecrets.set("stripe", keys);
}, 120_000);

afterAll(async () => {
    checkoutSecrets.delete("stripe");
    await mock?.stop();
    await f.close();
});

let seq = 0;
/** Sign a Stripe event the way Stripe does. */
function send(type: string, object: Record<string, unknown>, id?: string) {
    seq += 1;
    const body = JSON.stringify({
        id: id ?? `evt_${Date.now()}_${seq}`,
        object: "event",
        type,
        data: { object },
    });
    const signature = stripeClient(
        keys.secretKey
    ).webhooks.generateTestHeaderString({
        payload: body,
        secret: keys.webhookSecret,
    });
    return checkout.webhook(
        "stripe",
        new Headers({ "stripe-signature": signature }),
        body
    );
}

/** A fresh trader starts a Stripe Checkout for the 50k product. */
async function buy() {
    const { userId } = await f.payment();
    const started = await checkout.start({
        userId,
        productId: "50k",
        brokerId: "loopback",
    });
    return started._unsafeUnwrap();
}

const session = (paymentId: string, extra: Record<string, unknown> = {}) => ({
    object: "checkout.session",
    id: "cs_test_1",
    payment_status: "paid",
    metadata: { paymentId },
    ...extra,
});

/** Disputes name only the PaymentIntent; stripe-mock keeps no state, so answer its lookup. */
function intentFor(paymentId: string) {
    vi.spyOn(
        stripeClient(keys.secretKey).paymentIntents,
        "retrieve"
    ).mockResolvedValue({ metadata: { paymentId } } as never);
}

describe("Stripe checkout", () => {
    it("sends the trader to Stripe and back to the return page", async () => {
        const started = await buy();
        expect(started.redirectUrl).toMatch(HTTPS);
        expect(started.payment.status).toBe("pending");
        expect(started.payment.providerRef).toMatch(SESSION_ID);
    });

    it("pays once on checkout.session.completed, however often it arrives", async () => {
        const { payment } = await buy();
        const id = `evt_paid_${payment.id}`;
        await send("checkout.session.completed", session(payment.id), id);
        const again = await send(
            "checkout.session.completed",
            session(payment.id),
            id
        );
        expect(again._unsafeUnwrap()?.duplicate).toBe(true);
        expect(await f.state(payment.id)).toMatchObject({
            status: "paid",
            accounts: 1,
        });
    });

    it("waits on an unpaid completed session and fails it on async failure", async () => {
        const { payment } = await buy();
        const unpaid = await send(
            "checkout.session.completed",
            session(payment.id, { payment_status: "unpaid" })
        );
        expect(unpaid._unsafeUnwrap()).toBeNull();
        await send(
            "checkout.session.async_payment_failed",
            session(payment.id)
        );
        expect((await f.state(payment.id)).status).toBe("failed");
    });

    it("cancels an expired session", async () => {
        const { payment } = await buy();
        await send(
            "checkout.session.expired",
            session(payment.id, { payment_status: "unpaid" })
        );
        expect(await f.state(payment.id)).toMatchObject({
            status: "canceled",
            accounts: 0,
        });
    });

    it("refunds through Stripe; charge.refunded fails the account", async () => {
        const { payment } = await buy();
        await send("checkout.session.completed", session(payment.id));
        const refund = await checkout.refund(payment.id);
        expect(refund._unsafeUnwrap().requested).toBe(true);
        expect((await f.state(payment.id)).status).toBe("paid");

        const charge = {
            object: "charge",
            id: "ch_1",
            payment_intent: "pi_1",
            metadata: { paymentId: payment.id },
        };
        const partial = await send("charge.refunded", {
            ...charge,
            refunded: false,
        });
        expect(partial._unsafeUnwrap()).toBeNull();
        await send("charge.refunded", { ...charge, refunded: true });
        expect(await f.state(payment.id)).toMatchObject({
            status: "refunded",
            accountFailed: true,
        });
    });

    it("blocks on a dispute and charges back when it is lost", async () => {
        const { payment } = await buy();
        await send("checkout.session.completed", session(payment.id));
        intentFor(payment.id);
        const dispute = {
            object: "dispute",
            id: "dp_1",
            payment_intent: "pi_1",
        };
        await send("charge.dispute.created", {
            ...dispute,
            status: "needs_response",
        });
        expect((await f.state(payment.id)).status).toBe("disputed");
        await send("charge.dispute.closed", { ...dispute, status: "lost" });
        expect(await f.state(payment.id)).toMatchObject({
            status: "charged_back",
            accountFailed: true,
        });
    });

    it("reopens payouts when a dispute is won", async () => {
        const { payment } = await buy();
        await send("checkout.session.completed", session(payment.id));
        intentFor(payment.id);
        const dispute = {
            object: "dispute",
            id: "dp_2",
            payment_intent: "pi_2",
        };
        await send("charge.dispute.created", {
            ...dispute,
            status: "needs_response",
        });
        await send("charge.dispute.closed", { ...dispute, status: "won" });
        expect(await f.state(payment.id)).toMatchObject({
            status: "paid",
            accountFailed: false,
        });
    });

    it("fails the payment when Stripe cannot start a session", async () => {
        const { userId } = await f.payment();
        checkoutSecrets.delete("stripe");
        try {
            const res = await checkout.start({
                userId,
                productId: "50k",
                brokerId: "loopback",
            });
            expect(res._unsafeUnwrapErr()).toBe("checkout_unavailable");
        } finally {
            checkoutSecrets.set("stripe", keys);
        }
        const page = await checkout.list(userId, { limit: 10 } as never);
        const failed = page.data.find((p) => p.provider === "stripe");
        expect(failed?.status).toBe("failed");
    });

    it("ignores an event for a payment this deployment does not have", async () => {
        const res = await send(
            "checkout.session.completed",
            session("elsewhere")
        );
        expect(res._unsafeUnwrap()).toBeNull();
    });

    it("refuses an event with a bad signature", async () => {
        const res = await checkout.webhook(
            "stripe",
            new Headers({ "stripe-signature": "t=1,v1=bad" }),
            "{}"
        );
        expect(res._unsafeUnwrapErr()).toBe("payment_not_verified");
    });

    it("admin Complete asks Stripe, which says the session is unpaid", async () => {
        const { payment } = await buy();
        const res = await checkout.complete(payment.id);
        expect(res._unsafeUnwrapErr()).toBe("payment_not_verified");
        expect((await f.state(payment.id)).status).toBe("pending");
    });
});
