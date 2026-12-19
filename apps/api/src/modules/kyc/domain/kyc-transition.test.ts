import { kycStatuses } from "@propfirmcore/contracts/kyc";
import { describe, expect, it } from "vitest";
import { nextKycStatus } from "./kyc-transition.ts";

describe("nextKycStatus", () => {
    const open = ["none", "pending", "requires_input"] as const;

    it("open states take any provider status", () => {
        for (const from of open) {
            for (const to of kycStatuses) {
                expect(nextKycStatus(from, to)).toBe(to);
            }
        }
    });

    it("verified and rejected ignore every provider event", () => {
        for (const from of ["verified", "rejected"] as const) {
            for (const to of kycStatuses) {
                expect(nextKycStatus(from, to)).toBeNull();
            }
        }
    });

    it("a reopening event moves verified back to requires_input only", () => {
        expect(nextKycStatus("verified", "requires_input", true)).toBe(
            "requires_input"
        );
        expect(nextKycStatus("verified", "none", true)).toBeNull();
        expect(nextKycStatus("rejected", "requires_input", true)).toBeNull();
    });
});
