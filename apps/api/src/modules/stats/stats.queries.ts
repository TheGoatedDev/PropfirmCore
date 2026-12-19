import { TZDate } from "@date-fns/tz";
import type { Db } from "@propfirmcore/db";
import {
    fills,
    payments,
    payouts,
    ruleBreaches,
    tradingAccounts,
    user,
} from "@propfirmcore/db";
import { addDays, format, startOfDay, subDays } from "date-fns";
import { count, sql, sum } from "drizzle-orm";

const DAYS = 14;

// Day buckets group by column position: the timezone is a bound parameter,
// and Postgres treats the same parameter in SELECT and GROUP BY as different.

function buckets<K extends string>(
    keys: readonly K[],
    rows: { status: string; n: number; total: string | number | null }[]
): Record<K, { count: number; amount: number }> {
    const out = {} as Record<K, { count: number; amount: number }>;
    for (const k of keys) {
        out[k] = { count: 0, amount: 0 };
    }
    for (const r of rows) {
        if (r.status in out) {
            out[r.status as K] = { count: r.n, amount: Number(r.total ?? 0) };
        }
    }
    return out;
}

function perDay(days: string[], rows: { day: string; n: number }[]): number[] {
    const byDay = new Map(rows.map((r) => [r.day, r.n]));
    return days.map((d) => byDay.get(d) ?? 0);
}

/** Admin home figures. Daily series cover the last DAYS days in `tz`. */
export async function statsOverview(db: Db, tz: string) {
    const today = startOfDay(TZDate.tz(tz));
    const start = subDays(today, DAYS - 1);
    const days = Array.from({ length: DAYS }, (_, i) =>
        format(addDays(start, i), "yyyy-MM-dd")
    );
    const since = new Date(start.getTime()).toISOString();

    const fillDay = sql<string>`to_char((${fills.ts}::timestamptz at time zone ${tz})::date, 'YYYY-MM-DD')`;
    const breachDay = sql<string>`to_char((${ruleBreaches.ts}::timestamptz at time zone ${tz})::date, 'YYYY-MM-DD')`;
    const signupDay = sql<string>`to_char(((${user.createdAt} at time zone 'UTC') at time zone ${tz})::date, 'YYYY-MM-DD')`;

    const [
        accountRows,
        paymentRows,
        payoutRows,
        fillRows,
        signupRows,
        breachRows,
    ] = await Promise.all([
        db
            .select({
                productId: tradingAccounts.productId,
                status: tradingAccounts.status,
                n: count(),
            })
            .from(tradingAccounts)
            .groupBy(tradingAccounts.productId, tradingAccounts.status),
        db
            .select({
                status: payments.status,
                n: count(),
                total: sum(payments.amount),
            })
            .from(payments)
            .groupBy(payments.status),
        db
            .select({
                status: payouts.status,
                n: count(),
                total: sum(payouts.amount),
            })
            .from(payouts)
            .groupBy(payouts.status),
        db
            .select({ day: fillDay, n: count() })
            .from(fills)
            .where(sql`${fills.ts}::timestamptz >= ${since}::timestamptz`)
            .groupBy(sql`1`),
        db
            .select({ day: signupDay, n: count() })
            .from(user)
            .where(
                sql`(${user.createdAt} at time zone 'UTC') >= ${since}::timestamptz`
            )
            .groupBy(sql`1`),
        db
            .select({
                day: breachDay,
                severity: ruleBreaches.severity,
                n: count(),
            })
            .from(ruleBreaches)
            .where(
                sql`${ruleBreaches.ts}::timestamptz >= ${since}::timestamptz`
            )
            .groupBy(sql`1`, sql`2`),
    ]);

    const products = new Map<
        string,
        {
            productId: string;
            active: number;
            passed: number;
            failed: number;
        }
    >();
    for (const r of accountRows) {
        const p = products.get(r.productId) ?? {
            productId: r.productId,
            active: 0,
            passed: 0,
            failed: 0,
        };
        p[r.status] += r.n;
        products.set(r.productId, p);
    }
    const byProduct = [...products.values()];
    const total = (k: "active" | "passed" | "failed") =>
        byProduct.reduce((n, p) => n + p[k], 0);

    return {
        accounts: {
            active: total("active"),
            passed: total("passed"),
            failed: total("failed"),
            byProduct,
        },
        payments: buckets(
            ["pending", "paid", "failed", "canceled"] as const,
            paymentRows
        ),
        payouts: buckets(
            ["pending", "approved", "rejected", "paid"] as const,
            payoutRows
        ),
        days,
        fills: perDay(days, fillRows),
        signups: perDay(days, signupRows),
        breaches: {
            warn: perDay(
                days,
                breachRows.filter((r) => r.severity === "warn")
            ),
            flag: perDay(
                days,
                breachRows.filter((r) => r.severity === "flag")
            ),
        },
    };
}
