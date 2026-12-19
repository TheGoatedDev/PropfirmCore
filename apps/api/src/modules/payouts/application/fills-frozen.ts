import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type { TradingAccount } from "@propfirmcore/contracts/trading-accounts";
import type { Exec } from "@propfirmcore/db";
import { fillsFrozen } from "@propfirmcore/domain";
import { productPayout } from "@/modules/payouts/domain/payout-rules.ts";
import { loadOpen } from "@/modules/payouts/infrastructure/payouts.repo.ts";

export async function fillsFrozenForAccount(
    db: Exec,
    firm: FirmConfig,
    account: TradingAccount
): Promise<boolean> {
    const spec = productPayout(firm, account.productId);
    if (!spec) {
        return false;
    }
    const open = await loadOpen(db, account.id);
    return fillsFrozen(spec.mode, open);
}
