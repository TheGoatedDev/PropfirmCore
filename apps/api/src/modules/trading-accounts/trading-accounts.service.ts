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
        resyncRuleset: (id: string) => resyncAccountRuleset(db, firm, id),
    };
}

export type TradingAccounts = ReturnType<typeof makeTradingAccounts>;
