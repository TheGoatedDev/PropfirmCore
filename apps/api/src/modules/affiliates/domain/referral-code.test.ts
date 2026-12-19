import { referralCodeSchema } from "@propfirmcore/contracts/affiliates";
import { expect, it as test } from "vitest";
import { newReferralCode } from "./referral-code.ts";

test("makes 8 Crockford base32 characters", () => {
    for (let i = 0; i < 200; i += 1) {
        expect(referralCodeSchema.safeParse(newReferralCode()).success).toBe(
            true
        );
    }
});

test("maps every byte into the alphabet", () => {
    expect(
        newReferralCode(() => new Uint8Array([0, 31, 32, 255, 8, 18, 21, 27]))
    ).toBe("0Z0Z8JNV");
});
