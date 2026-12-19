import type { KycProvider } from "@propfirmcore/contracts/kyc";
import type { KycAdapter } from "@/modules/kyc/domain/kyc.port.ts";
import { stripeIdentityAdapter } from "./stripe-identity.ts";

/** `manual` has no adapter: staff verify off-platform. */
export const kycAdapters: Partial<Record<KycProvider, KycAdapter>> = {
    stripe: stripeIdentityAdapter,
};

export function getKycAdapter(provider: string): KycAdapter | undefined {
    return kycAdapters[provider as KycProvider];
}
