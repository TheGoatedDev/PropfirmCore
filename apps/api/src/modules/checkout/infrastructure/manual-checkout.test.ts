import { describe, expect, it } from "vitest";
import { manualAdapter } from "@/modules/checkout/infrastructure/manual-checkout.ts";

describe("manualAdapter", () => {
    it("create has no redirect", async () => {
        const session = await manualAdapter.create({
            paymentId: "p1",
            userId: "u1",
            productId: "50k",
            productName: "50k",
            amount: 99,
            currency: "usd",
        });
        expect(session).toEqual({ paymentId: "p1", redirectUrl: null });
    });

    it("verify always holds the money", async () => {
        const result = await manualAdapter.verify({
            paymentId: "p1",
            providerRef: null,
        });
        expect(result._unsafeUnwrap()).toEqual({ paymentId: "p1" });
    });

    it("has no webhook", async () => {
        const result = await manualAdapter.parseWebhook(new Headers(), "{}");
        expect(result._unsafeUnwrapErr().code).toBe("not_found");
    });

    it("refunds at once", async () => {
        const result = await manualAdapter.refund({
            paymentId: "p1",
            providerRef: null,
            amount: 99,
            currency: "usd",
        });
        expect(result._unsafeUnwrap()).toBe("done");
    });
});
