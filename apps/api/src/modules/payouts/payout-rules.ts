import type { FirmConfig } from "@propfirmcore/contracts/firm";
import {
    availablePayout,
    fillsFrozen,
    type Payout,
    reservedAmount,
    type TradingAccount,
} from "@propfirmcore/domain";
import { type Exec, loadOpen } from "./payouts.repo.ts";

export function productPayout(firm: FirmConfig, productId: string) {
    return firm.products.find((p) => p.id === productId)?.payout;
}

export type PayoutResult =
    | { ok: true; payout: Payout; tradingAccount: TradingAccount | null }
    | { ok: false; error: string };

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
