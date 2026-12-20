import type { PayoutRail } from "@propfirmcore/contracts/payouts";
import type { TradingAccount } from "@propfirmcore/contracts/trading-accounts";
import { event } from "@propfirmcore/telemetry";
import type { Infra } from "@/container.ts";
import { applyRailReport } from "@/modules/payouts/application/apply-rail-event.ts";
import { approvePayout } from "@/modules/payouts/application/approve-payout.ts";
import { fillsFrozenForAccount } from "@/modules/payouts/application/fills-frozen.ts";
import { payPayout } from "@/modules/payouts/application/pay-payout.ts";
import { rejectPayout } from "@/modules/payouts/application/reject-payout.ts";
import type { RequestPayoutInput } from "@/modules/payouts/application/request-payout.ts";
import { requestPayout } from "@/modules/payouts/application/request-payout.ts";
import type { RailEvent } from "@/modules/payouts/domain/payout-rail.port.ts";
import { keyForRef } from "@/modules/payouts/infrastructure/payouts.repo.ts";

export function makePayouts({
    db,
    firm,
    bridgeOf,
    dataKey,
}: Pick<Infra, "db" | "firm" | "bridgeOf" | "dataKey">) {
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
            return payPayout(db, firm, dataKey, id);
        },
        /** A rail event; one naming only the rail's ref goes to that payout's current attempt. */
        railReport: async (rail: PayoutRail, report: RailEvent) => {
            const key =
                report.key ??
                (report.ref ? await keyForRef(db, rail, report.ref) : null);
            return key ? await applyRailReport(db, { ...report, key }) : null;
        },
        fillsFrozen: (account: TradingAccount) =>
            fillsFrozenForAccount(db, firm, account),
    };
}

export type Payouts = ReturnType<typeof makePayouts>;
