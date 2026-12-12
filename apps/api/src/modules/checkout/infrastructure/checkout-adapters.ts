import type { CheckoutAdapter } from "@/modules/checkout/domain/checkout.port.ts";
import { manualAdapter } from "@/modules/checkout/infrastructure/manual-checkout.ts";

export const checkoutAdapters: Record<string, CheckoutAdapter> = {
    manual: manualAdapter,
};

export function getAdapter(provider: string): CheckoutAdapter | undefined {
    return checkoutAdapters[provider];
}
