import { getKycAdapter } from "./kyc-adapters.ts";

/** Admin link to the provider's record of this check, when it documents one. */
export function kycDashboardUrl(
    provider: string | null,
    ref: string | null
): string | null {
    return provider && ref
        ? (getKycAdapter(provider)?.dashboardUrl(ref) ?? null)
        : null;
}
