import { describe, expect, it } from "vitest";
import { requestPayoutFormSchema } from "./payout-form.ts";

describe("requestPayoutFormSchema", () => {
    it("takes the typed major-unit amount", () => {
        expect(requestPayoutFormSchema.parse({ amount: "12.5" })).toEqual({
            amount: 12.5,
        });
    });

    it("rejects an empty or zero amount", () => {
        expect(requestPayoutFormSchema.safeParse({ amount: "0" }).success).toBe(
            false,
        );
        expect(requestPayoutFormSchema.safeParse({ amount: "" }).success).toBe(
            false,
        );
    });
});
