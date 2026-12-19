import type { paymentStatuses } from "@propfirmcore/contracts/checkout";

export type PaymentStatus = (typeof paymentStatuses)[number];

/** What a provider (or an admin action) says happened to a payment. */
export type PaymentEventType =
    | "paid"
    | "failed"
    | "canceled"
    | "refunded"
    | "disputed"
    | "dispute_won"
    | "dispute_lost";

/**
 * The status an event moves a payment to, or `null` when it does not apply
 * from this status. Mirrors `transition` in packages/specs/checkout.qnt.
 */
export function paymentTransition(
    status: PaymentStatus,
    type: PaymentEventType
): PaymentStatus | null {
    switch (`${status}:${type}`) {
        case "pending:paid":
            return "paid";
        case "pending:failed":
            return "failed";
        case "pending:canceled":
            return "canceled";
        case "paid:refunded":
            return "refunded";
        case "paid:disputed":
            return "disputed";
        case "disputed:dispute_won":
            return "paid";
        case "disputed:dispute_lost":
            return "charged_back";
        default:
            return null;
    }
}

/** Statuses that fail the payment's trading account. */
export const failsAccount = (s: PaymentStatus) =>
    s === "refunded" || s === "charged_back";
