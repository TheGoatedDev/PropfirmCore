import { describe, expect, it } from "vitest";
import { kycBannerState } from "./kyc-banner-state.ts";

const on = (provider: "manual" | "stripe") => ({
    enabled: true,
    gate: "payout" as const,
    provider,
});

describe("kycBannerState", () => {
    it("hides when KYC is off or verified", () => {
        expect(
            kycBannerState({ kyc: null, kycStatus: "none", kycLastError: null })
        ).toBeNull();
        expect(
            kycBannerState({
                kyc: on("stripe"),
                kycStatus: "verified",
                kycLastError: null,
            })
        ).toBeNull();
    });

    it("manual: contact line, no action", () => {
        const s = kycBannerState(
            { kyc: on("manual"), kycStatus: "none", kycLastError: null },
            "help@firm.test"
        );
        expect(s).toMatchObject({
            title: "KYC required",
            body: "Contact help@firm.test to verify your identity.",
            action: null,
        });
    });

    it("provider: start, then retry with the reason", () => {
        expect(
            kycBannerState({
                kyc: on("stripe"),
                kycStatus: "none",
                kycLastError: null,
            })?.action
        ).toBe("start");
        expect(
            kycBannerState({
                kyc: on("stripe"),
                kycStatus: "requires_input",
                kycLastError: "document_expired",
            })
        ).toMatchObject({
            action: "retry",
            body: "Your document has expired. Try again with another document.",
        });
    });

    it("pending and rejected have no action", () => {
        expect(
            kycBannerState({
                kyc: on("stripe"),
                kycStatus: "pending",
                kycLastError: null,
            })
        ).toMatchObject({ title: "Checking your documents", action: null });
        expect(
            kycBannerState(
                {
                    kyc: on("stripe"),
                    kycStatus: "rejected",
                    kycLastError: "other",
                },
                "help@firm.test"
            )
        ).toMatchObject({ body: "Contact help@firm.test.", action: null });
    });
});
