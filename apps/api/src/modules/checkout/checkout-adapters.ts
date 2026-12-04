import type { CheckoutAdapter } from "./checkout.port.ts";
import { manualAdapter } from "./manual-checkout.ts";

export const checkoutAdapters: Record<string, CheckoutAdapter> = {
    manual: manualAdapter,
};

export function getAdapter(provider: string): CheckoutAdapter | undefined {
    return checkoutAdapters[provider];
}
