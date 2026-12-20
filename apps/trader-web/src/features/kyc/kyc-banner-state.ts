import type { Me } from "@propfirmcore/contracts/auth";
import { kycErrorCopy } from "@propfirmcore/ui/lib/kyc";

export interface KycBannerState {
    /** `start` opens a new session, `retry` resumes one; null: nothing to click. */
    action: "start" | "retry" | null;
    body: string | null;
    title: string;
    tone: "warning" | "default";
}

type KycMe = Pick<Me, "kyc" | "kycLastError" | "kycStatus">;

/** What the KYC banner shows; null when KYC is off or done. */
export function kycBannerState(
    me: KycMe,
    supportEmail?: string
): KycBannerState | null {
    if (!me.kyc || me.kycStatus === "verified") {
        return null;
    }
    const contact = `Contact ${supportEmail ?? "support"} to verify your identity.`;
    const manual = me.kyc.provider === "manual";
    switch (me.kycStatus) {
        case "pending":
            return {
                tone: "default",
                title: "Checking your documents",
                body: "This page updates when the result arrives.",
                action: null,
            };
        case "rejected":
            return {
                tone: "warning",
                title: "Verification rejected",
                body: `Contact ${supportEmail ?? "support"}.`,
                action: null,
            };
        case "requires_input":
            return {
                tone: "warning",
                title: "KYC required",
                body: manual
                    ? contact
                    : `${kycErrorCopy[me.kycLastError ?? "other"]} Try again with another document.`,
                action: manual ? null : "retry",
            };
        default:
            return {
                tone: "warning",
                title: "KYC required",
                body: manual ? contact : null,
                action: manual ? null : "start",
            };
    }
}
