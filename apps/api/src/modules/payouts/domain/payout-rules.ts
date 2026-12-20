import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type { Payout } from "@propfirmcore/contracts/payouts";
import type { TradingAccount } from "@propfirmcore/contracts/trading-accounts";
import { availablePayout, fillsFrozen } from "@propfirmcore/domain";

export function productPayout(firm: FirmConfig, productId: string) {
    return firm.products.find((p) => p.id === productId)?.payout;
}

export interface PayoutDone {
    payout: Payout;
    tradingAccount: TradingAccount | null;
}

export type PayoutError =
    | { code: "rail_refused"; detail: string }
    | "not_found"
    | "forbidden"
    | "destination_not_usable"
    | "payout_sending"
    | "rail_not_ready"
    | "kyc_required"
    | "not_pending"
    | "not_approved"
    | "already_paid"
    | "not_funded"
    | "amount_too_high"
    | "payment_disputed"
    | "uncoverable"
    | "unknown_product"
    | "unknown_bridge"
    | "bridge_failed";

export function availableFor(
    account: TradingAccount,
    firm: FirmConfig,
    open: Payout[],
    exceptId?: string
) {
    const spec = productPayout(firm, account.productId);
    if (!spec) {
        return 0;
    }
    return availablePayout(account, spec.split, open, exceptId);
}

/** The broker stays frozen while any payout other than `exceptId` is held. */
export function staysFrozen(
    firm: FirmConfig,
    productId: string,
    open: Pick<Payout, "id" | "status">[],
    exceptId: string
) {
    return fillsFrozen(
        productPayout(firm, productId)?.mode,
        open.filter((p) => p.id !== exceptId)
    );
}
