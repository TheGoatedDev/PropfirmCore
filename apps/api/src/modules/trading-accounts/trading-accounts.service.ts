import { event } from "@propfirmcore/telemetry";
import type { Infra } from "@/container.ts";
import {
    forceFailAccount,
    forcePassAccount,
    reactivateAccount,
    resyncAccountRuleset,
} from "./change-status.ts";

export function makeTradingAccounts({ db, firm }: Pick<Infra, "db" | "firm">) {
    return {
        fail: (id: string) => forceFailAccount(db, id),
        reactivate: (id: string) => reactivateAccount(db, id),
        pass: (id: string) => forcePassAccount(db, id),
        resyncRuleset: (id: string) => {
            event.set({ "app.trading_account.id": id });
            return resyncAccountRuleset(db, firm, id).map((next) => {
                event.set({
                    "app.trading_account.status": next.status,
                    "app.trading_account.phase_index": next.phaseIndex,
                });
                return next;
            });
        },
    };
}

export type TradingAccounts = ReturnType<typeof makeTradingAccounts>;
