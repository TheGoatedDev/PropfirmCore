import type { TradingAccount } from "@propfirmcore/contracts/trading-accounts";
import { event } from "@propfirmcore/telemetry";
import type { Infra } from "@/container.ts";
import { approvePayout } from "@/modules/payouts/application/approve-payout.ts";
import { fillsFrozenForAccount } from "@/modules/payouts/application/fills-frozen.ts";
import { markPayoutPaid } from "@/modules/payouts/application/mark-payout-paid.ts";
import { rejectPayout } from "@/modules/payouts/application/reject-payout.ts";
import type { RequestPayoutInput } from "@/modules/payouts/application/request-payout.ts";
import { requestPayout } from "@/modules/payouts/application/request-payout.ts";

export function makePayouts({
    db,
    firm,
    bridgeOf,
}: Pick<Infra, "db" | "firm" | "bridgeOf">) {
    return {
        request: (input: RequestPayoutInput) => {
            event.set({ "app.trading_account.id": input.tradingAccountId });
            return requestPayout(db, firm, bridgeOf, input);
        },
        approve: (id: string) => {
            event.set({ "app.payout.id": id });
            return approvePayout(db, firm, bridgeOf, id);
        },
        reject: (id: string) => {
            event.set({ "app.payout.id": id });
            return rejectPayout(db, firm, bridgeOf, id);
        },
        markPaid: (id: string) => {
            event.set({ "app.payout.id": id });
            return markPayoutPaid(db, firm, id);
        },
        fillsFrozen: (account: TradingAccount) =>
            fillsFrozenForAccount(db, firm, account),
    };
}

export type Payouts = ReturnType<typeof makePayouts>;
