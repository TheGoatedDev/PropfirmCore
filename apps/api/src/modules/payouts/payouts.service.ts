import type { TradingAccount } from "@propfirmcore/contracts/trading-accounts";
import { event } from "@propfirmcore/telemetry";
import type { Infra } from "@/container.ts";
import { approvePayout } from "./approve-payout.ts";
import { markPayoutPaid } from "./mark-payout-paid.ts";
import { fillsFrozenForAccount } from "./payout-rules.ts";
import { rejectPayout } from "./reject-payout.ts";
import { requestPayout } from "./request-payout.ts";

export function makePayouts({
    db,
    firm,
    bridgeOf,
}: Pick<Infra, "db" | "firm" | "bridgeOf">) {
    return {
        request: (input: {
            userId: string;
            tradingAccountId: string;
            amount: number;
        }) => {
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
