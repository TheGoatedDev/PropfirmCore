import type { TradingAccount } from "@propfirmcore/domain";
import type { Infra } from "@/container.ts";
import { approvePayout } from "./approve-payout.ts";
import { markPayoutPaid } from "./mark-payout-paid.ts";
import { fillsFrozenForAccount } from "./payout-rules.ts";
import { rejectPayout } from "./reject-payout.ts";
import { requestPayout } from "./request-payout.ts";

export function makePayouts({ db, firm }: Pick<Infra, "db" | "firm">) {
    return {
        request: (input: {
            userId: string;
            tradingAccountId: string;
            amount: number;
        }) => requestPayout(db, firm, input),
        approve: (id: string) => approvePayout(db, firm, id),
        reject: (id: string) => rejectPayout(db, firm, id),
        markPaid: (id: string) => markPayoutPaid(db, firm, id),
        fillsFrozen: (account: TradingAccount) =>
            fillsFrozenForAccount(db, firm, account),
    };
}

export type Payouts = ReturnType<typeof makePayouts>;
