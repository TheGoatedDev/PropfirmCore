import { describe, expect, it } from "vitest";
import { circleOutcome, usdcAmount } from "./usdc-rail.ts";

describe("circleOutcome", () => {
    it.each([
        ["COMPLETE", "sent"],
        ["FAILED", "failed"],
        ["DENIED", "failed"],
        ["CANCELLED", "failed"],
        ["CONFIRMED", "pending"],
        ["STUCK", "pending"],
        ["INITIATED", "pending"],
    ])("%s is %s", (state, outcome) => {
        expect(circleOutcome(state)).toBe(outcome);
    });
});

describe("usdcAmount", () => {
    it("is a 2-decimal string for USD, null for other currencies", () => {
        expect(usdcAmount(100, "USD")).toBe("100.00");
        expect(usdcAmount(1234.5, "usd")).toBe("1234.50");
        expect(usdcAmount(0.1 + 0.2, "USD")).toBe("0.30");
        expect(usdcAmount(100, "EUR")).toBeNull();
    });
});
