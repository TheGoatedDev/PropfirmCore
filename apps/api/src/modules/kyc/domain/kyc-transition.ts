import type { KycStatus } from "@propfirmcore/contracts/kyc";

/** States a provider event cannot leave; only an admin moves them. */
const final: ReadonlySet<KycStatus> = new Set(["verified", "rejected"]);

/**
 * The status a provider event moves the User to, or null to ignore it.
 * `reopens` (Didit `Kyc Expired`) may move `verified` back to `requires_input`.
 */
export function nextKycStatus(
    from: KycStatus,
    to: KycStatus,
    reopens = false
): KycStatus | null {
    if (final.has(from)) {
        return reopens && from === "verified" && to === "requires_input"
            ? to
            : null;
    }
    return to;
}
