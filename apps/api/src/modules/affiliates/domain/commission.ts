import { fromMinor, toMinor } from "@propfirmcore/contracts/shared";
import { addMonths } from "date-fns";

export type CommissionStatus = "accrued" | "held" | "reversed";

const failsMoney = new Set(["refunded", "charged_back"]);

/**
 * What a Payment moving from `from` to `to` does to its Commission
 * (ADR 0034, packages/specs/checkout.qnt `commissionAfter`). `accrue` means
 * a new Commission may be made; `clawback` means a paid one must be offset.
 */
export function commissionMove(
    from: string,
    to: string,
    current: { status: CommissionStatus; paid: boolean } | null
): { accrue: boolean; status?: CommissionStatus; clawback: boolean } {
    if (from === "pending" && to === "paid") {
        return { accrue: current === null, clawback: false };
    }
    if (!current) {
        return { accrue: false, clawback: false };
    }
    if (to === "disputed" && current.status === "accrued" && !current.paid) {
        return { accrue: false, status: "held", clawback: false };
    }
    if (from === "disputed" && to === "paid" && current.status === "held") {
        return { accrue: false, status: "accrued", clawback: false };
    }
    if (failsMoney.has(to) && current.status !== "reversed") {
        return { accrue: false, status: "reversed", clawback: current.paid };
    }
    return { accrue: false, clawback: false };
}

/** A purchase earns only inside the Commission window after sign-up. */
export function inCommissionWindow(
    referredAt: Date,
    purchasedAt: Date,
    windowMonths: number
): boolean {
    return purchasedAt < addMonths(referredAt, windowMonths);
}

/** Amount times rate, rounded to the currency's minor unit. */
export function commissionAmount(
    amount: number,
    rate: number,
    currency: string
): number {
    return fromMinor(toMinor(amount * rate, currency), currency);
}
