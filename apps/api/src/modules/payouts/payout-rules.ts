import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type { Payout } from "@propfirmcore/contracts/payouts";
import type { TradingAccount } from "@propfirmcore/contracts/trading-accounts";
import type { Exec } from "@propfirmcore/db";
import {
    availablePayout,
    fillsFrozen,
    reservedAmount,
} from "@propfirmcore/domain";
import { loadOpen } from "./payouts.repo.ts";

export function productPayout(firm: FirmConfig, productId: string) {
    return firm.products.find((p) => p.id === productId)?.payout;
}

export type PayoutDone = {
    payout: Payout;
    tradingAccount: TradingAccount | null;
};

export type PayoutError =
    | "not_found"
    | "forbidden"
    | "kyc_required"
    | "not_pending"
    | "not_approved"
    | "already_paid"
    | "not_funded"
    | "amount_too_high"
    | "uncoverable"
    | "unknown_product"
    | "unknown_bridge"
    | "bridge_failed";

export function availableFor(
    account: TradingAccount,
    firm: FirmConfig,
    open: Payout[],
    exceptId?: string,
) {
    const spec = productPayout(firm, account.productId);
    if (!spec) return 0;
    return availablePayout(account, spec.split, reservedAmount(open, exceptId));
}

export async function fillsFrozenForAccount(
    db: Exec,
    firm: FirmConfig,
    account: TradingAccount,
): Promise<boolean> {
    const spec = productPayout(firm, account.productId);
    if (!spec) return false;
    const open = await loadOpen(db, account.id);
    return fillsFrozen(spec.mode, open);
}
