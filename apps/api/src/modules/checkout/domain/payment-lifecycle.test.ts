import { describe, expect, it } from "vitest";
import { paymentTransition } from "./payment-lifecycle.ts";

describe("paymentTransition", () => {
    it.each([
        ["pending", "paid", "paid"],
        ["pending", "failed", "failed"],
        ["pending", "canceled", "canceled"],
        ["paid", "refunded", "refunded"],
        ["paid", "disputed", "disputed"],
        ["disputed", "dispute_won", "paid"],
        ["disputed", "dispute_lost", "charged_back"],
    ] as const)("%s + %s = %s", (from, type, to) => {
        expect(paymentTransition(from, type)).toBe(to);
    });

    it.each([
        ["canceled", "paid"],
        ["failed", "paid"],
        ["pending", "refunded"],
        ["disputed", "refunded"],
        ["refunded", "disputed"],
        ["charged_back", "dispute_won"],
        ["paid", "paid"],
    ] as const)("%s + %s does not apply", (from, type) => {
        expect(paymentTransition(from, type)).toBeNull();
    });
});
