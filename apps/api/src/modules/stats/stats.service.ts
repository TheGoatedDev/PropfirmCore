import { toMinor } from "@propfirmcore/contracts/shared";
import type { Infra } from "@/container.ts";
import { statsOverview } from "./stats.queries.ts";

type Buckets<K extends string> = Record<K, { count: number; amount: number }>;

export function makeStats({ db, firm }: Pick<Infra, "db" | "firm">) {
    return {
        /** Admin home figures, money in minor units of the firm currency. */
        async overview() {
            const stats = await statsOverview(db, firm.dailyClose.tz);
            const currency = firm.checkout.currency;
            const minor = <K extends string>(buckets: Buckets<K>) => {
                const out = { ...buckets };
                for (const k of Object.keys(out) as K[]) {
                    out[k] = {
                        ...out[k],
                        amount: toMinor(out[k].amount, currency),
                    };
                }
                return out;
            };
            return {
                ...stats,
                currency: currency.toUpperCase(),
                payments: minor(stats.payments),
                payouts: minor(stats.payouts),
            };
        },
    };
}

export type Stats = ReturnType<typeof makeStats>;
