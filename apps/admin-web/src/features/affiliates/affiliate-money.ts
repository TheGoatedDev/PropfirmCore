import { fromMinor } from "@propfirmcore/contracts/shared";
import { formatAmount } from "@propfirmcore/ui/lib/format";

/** Minor units as a signed amount with its currency code. */
export function money(minor: number, currency: string): string {
    return `${formatAmount(fromMinor(minor, currency))} ${currency}`;
}
