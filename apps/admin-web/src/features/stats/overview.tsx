import {
    errorMessage,
    getFirmQueryKey,
    getStatsOverviewQueryOptions,
} from "@propfirmcore/api-client";
import { fromMinor } from "@propfirmcore/contracts/shared";
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from "@propfirmcore/ui/components/card";
import type { ChartSeries } from "@propfirmcore/ui/components/chart";
import {
    ChartCard,
    ChartLegend,
    ColumnChart,
    StackedBars,
} from "@propfirmcore/ui/components/chart";
import { EmptyNote } from "@propfirmcore/ui/components/page-section";
import { formatAmount, formatPercent } from "@propfirmcore/ui/lib/format";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { format, parseISO } from "date-fns";
import {
    ArrowRight,
    Banknote,
    Check,
    CircleDot,
    Clock,
    Flag,
    TriangleAlert,
    X,
} from "lucide-react";
import type { ReactNode } from "react";
import { fetchFirm } from "@/features/firm/firm-api.ts";
import { useCan } from "@/hooks/use-access.ts";

const accountSeries: ChartSeries[] = [
    {
        key: "passed",
        label: "Passed",
        color: "var(--chart-passed)",
        icon: <Check aria-hidden className="size-3" />,
    },
    {
        key: "active",
        label: "Active",
        color: "var(--chart-active)",
        icon: <CircleDot aria-hidden className="size-3" />,
    },
    {
        key: "failed",
        label: "Failed",
        color: "var(--chart-failed)",
        icon: <X aria-hidden className="size-3" />,
    },
];
const breachSeries: ChartSeries[] = [
    {
        key: "warn",
        label: "Warnings",
        color: "var(--chart-warn)",
        icon: <TriangleAlert aria-hidden className="size-3" />,
    },
    {
        key: "flag",
        label: "Flags",
        color: "var(--chart-flag)",
        icon: <Flag aria-hidden className="size-3" />,
    },
];

function useOverview() {
    return useQuery({
        ...getStatsOverviewQueryOptions(),
        refetchInterval: 30_000,
    });
}

function dayLabels(days: string[]): string[] {
    return days.map((d, i) =>
        i === days.length - 1 ? "Today" : format(parseISO(d), "MMM d")
    );
}

function AttentionTile({
    to,
    status,
    icon,
    label,
    count,
    amount,
    currency,
    testId,
}: {
    to: "/payments" | "/payouts";
    status: string;
    icon: ReactNode;
    label: string;
    count: number;
    amount: number;
    currency: string;
    testId: string;
}) {
    const idle = count === 0;
    return (
        <Link
            className="group focus-visible:ring-ring/50 rounded-xl outline-none focus-visible:ring-3"
            data-testid={testId}
            search={{ status } as never}
            to={to}
        >
            <Card
                className="group-hover:bg-muted/40 h-full transition-colors"
                size="sm"
            >
                <CardContent className="flex items-start gap-3">
                    <span
                        className={
                            idle
                                ? "bg-muted text-muted-foreground flex size-8 shrink-0 items-center justify-center rounded-lg"
                                : "bg-warning-subtle text-warning flex size-8 shrink-0 items-center justify-center rounded-lg"
                        }
                    >
                        {icon}
                    </span>
                    <div className="min-w-0 flex-1">
                        <div className="text-muted-foreground text-sm">
                            {label}
                        </div>
                        <div className="text-2xl font-semibold">{count}</div>
                        <div className="text-muted-foreground text-sm">
                            {idle
                                ? "Nothing waiting"
                                : `${formatAmount(fromMinor(amount, currency))} ${currency}`}
                        </div>
                    </div>
                    <ArrowRight
                        aria-hidden
                        className="text-muted-foreground size-4 transition-transform group-hover:translate-x-0.5"
                    />
                </CardContent>
            </Card>
        </Link>
    );
}

function Kpi({
    label,
    value,
    detail,
    testId,
}: {
    label: string;
    value: ReactNode;
    detail: ReactNode;
    testId?: string;
}) {
    return (
        <div className="space-y-1" data-testid={testId}>
            <div className="text-muted-foreground text-sm">{label}</div>
            <div className="text-3xl font-semibold tracking-tight">{value}</div>
            <div className="text-muted-foreground text-sm">{detail}</div>
        </div>
    );
}

// The overview needs tradingAccount:list; other Staff get a pointer instead.
export function Overview() {
    const can = useCan();
    if (can("tradingAccount", "list")) {
        return <AdminHome />;
    }
    return (
        <div data-testid="home-heading">
            <EmptyNote>Pick a section from the menu.</EmptyNote>
        </div>
    );
}

function AdminHome() {
    const can = useCan();
    const overview = useOverview();
    const firm = useQuery({
        queryKey: getFirmQueryKey(),
        queryFn: fetchFirm,
        enabled: can("firm", "read"),
    });

    if (overview.isError) {
        return (
            <div data-testid="home-heading">
                <EmptyNote>
                    {errorMessage(
                        overview.error,
                        "Could not load the overview"
                    )}
                </EmptyNote>
            </div>
        );
    }

    const o = overview.data;
    const currency =
        o?.currency ?? (firm.data?.checkout.currency ?? "USD").toUpperCase();
    const names = new Map(
        (firm.data?.products ?? []).map((p) => [p.id, p.name])
    );
    const decided = o ? o.accounts.passed + o.accounts.failed : 0;
    const labels = o ? dayLabels(o.days) : [];

    return (
        <div
            className="space-y-6 transition-opacity data-[stale=true]:opacity-60"
            data-stale={overview.isFetching && !overview.isPending}
            data-testid="home-heading"
        >
            <section aria-labelledby="attention" className="space-y-3">
                <h2 className="text-base font-medium" id="attention">
                    Needs attention
                </h2>
                <div className="grid gap-3 md:grid-cols-3">
                    <AttentionTile
                        amount={o?.payments.pending.amount ?? 0}
                        count={o?.payments.pending.count ?? 0}
                        currency={currency}
                        icon={<Clock className="size-4" />}
                        label="Payments to complete"
                        status="pending"
                        testId="attention-payments"
                        to="/payments"
                    />
                    <AttentionTile
                        amount={o?.payouts.pending.amount ?? 0}
                        count={o?.payouts.pending.count ?? 0}
                        currency={currency}
                        icon={<Clock className="size-4" />}
                        label="Payouts to review"
                        status="pending"
                        testId="attention-payouts-pending"
                        to="/payouts"
                    />
                    <AttentionTile
                        amount={o?.payouts.approved.amount ?? 0}
                        count={o?.payouts.approved.count ?? 0}
                        currency={currency}
                        icon={<Banknote className="size-4" />}
                        label="Approved, not yet paid"
                        status="approved"
                        testId="attention-payouts-approved"
                        to="/payouts"
                    />
                </div>
            </section>

            <Card>
                <CardContent className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
                    <Kpi
                        detail={
                            o
                                ? `${(o.accounts.active + decided).toLocaleString("en-US")} opened in total`
                                : " "
                        }
                        label="Active trading accounts"
                        testId="accounts-count"
                        value={
                            o ? o.accounts.active.toLocaleString("en-US") : "–"
                        }
                    />
                    <Kpi
                        detail={
                            o
                                ? `${o.accounts.passed} passed, ${o.accounts.failed} failed`
                                : " "
                        }
                        label="Pass rate"
                        value={
                            o && decided
                                ? formatPercent(
                                      Math.round(
                                          (o.accounts.passed / decided) * 1000
                                      ) / 1000
                                  )
                                : "–"
                        }
                    />
                    <Kpi
                        detail={
                            o
                                ? `${currency} from ${o.payments.paid.count.toLocaleString("en-US")} ${o.payments.paid.count === 1 ? "payment" : "payments"}`
                                : " "
                        }
                        label="Fees collected"
                        value={
                            o
                                ? formatAmount(
                                      fromMinor(
                                          o.payments.paid.amount,
                                          currency
                                      )
                                  )
                                : "–"
                        }
                    />
                    <Kpi
                        detail={
                            o
                                ? `${currency} across ${o.payouts.paid.count} ${o.payouts.paid.count === 1 ? "payout" : "payouts"}`
                                : " "
                        }
                        label="Paid out"
                        value={
                            o
                                ? formatAmount(
                                      fromMinor(o.payouts.paid.amount, currency)
                                  )
                                : "–"
                        }
                    />
                </CardContent>
            </Card>

            {o ? (
                <div className="grid gap-4 lg:grid-cols-2">
                    <ChartCard
                        chart={
                            <ColumnChart
                                categories={o.days}
                                data={{ fills: o.fills }}
                                emphasizeLast
                                labels={labels}
                                series={[
                                    {
                                        key: "fills",
                                        label: "Fills",
                                        color: "var(--chart-ink)",
                                    },
                                ]}
                                title="Fills per day"
                            />
                        }
                        description="Executions reported by brokers, last 14 days."
                        table={{
                            columns: ["Day", "Fills"],
                            rows: o.days.map((d, i) => [d, o.fills[i]]),
                        }}
                        title="Fills per day"
                    />
                    <ChartCard
                        chart={
                            <ColumnChart
                                categories={o.days}
                                data={{ signups: o.signups }}
                                emphasizeLast
                                labels={labels}
                                series={[
                                    {
                                        key: "signups",
                                        label: "Sign-ups",
                                        color: "var(--chart-ink)",
                                    },
                                ]}
                                title="Sign-ups per day"
                            />
                        }
                        description="New user accounts, last 14 days."
                        table={{
                            columns: ["Day", "Sign-ups"],
                            rows: o.days.map((d, i) => [d, o.signups[i]]),
                        }}
                        title="Sign-ups per day"
                    />
                    <ChartCard
                        chart={
                            o.breaches.warn.every((n) => n === 0) &&
                            o.breaches.flag.every((n) => n === 0) ? (
                                <EmptyNote>
                                    No breaches in the last 14 days.
                                </EmptyNote>
                            ) : (
                                <ColumnChart
                                    categories={o.days}
                                    data={o.breaches}
                                    labels={labels}
                                    series={breachSeries}
                                    title="Breaches per day"
                                />
                            )
                        }
                        description="Optional-rule breaches, last 14 days. Warnings count toward max warnings; flags are for admins only."
                        legend={<ChartLegend series={breachSeries} />}
                        table={{
                            columns: ["Day", "Warnings", "Flags"],
                            rows: o.days.map((d, i) => [
                                d,
                                o.breaches.warn[i],
                                o.breaches.flag[i],
                            ]),
                        }}
                        title="Breaches per day"
                    />
                    <ChartCard
                        chart={
                            o.accounts.byProduct.length ? (
                                <StackedBars
                                    rows={[...o.accounts.byProduct]
                                        .sort(
                                            (a, b) =>
                                                b.active +
                                                b.passed +
                                                b.failed -
                                                (a.active + a.passed + a.failed)
                                        )
                                        .map((p) => ({
                                            key: p.productId,
                                            label:
                                                names.get(p.productId) ??
                                                p.productId,
                                            values: {
                                                passed: p.passed,
                                                active: p.active,
                                                failed: p.failed,
                                            },
                                        }))}
                                    series={accountSeries}
                                    title="Trading accounts by product"
                                />
                            ) : (
                                <EmptyNote>No trading accounts yet.</EmptyNote>
                            )
                        }
                        description="Every account opened, by where it stands now."
                        legend={<ChartLegend series={accountSeries} />}
                        table={{
                            columns: ["Product", "Passed", "Active", "Failed"],
                            rows: o.accounts.byProduct.map((p) => [
                                names.get(p.productId) ?? p.productId,
                                p.passed,
                                p.active,
                                p.failed,
                            ]),
                        }}
                        title="Trading accounts by product"
                    />
                </div>
            ) : (
                <Card>
                    <CardHeader>
                        <CardTitle>Loading activity</CardTitle>
                        <CardDescription>
                            Fetching the latest figures…
                        </CardDescription>
                    </CardHeader>
                </Card>
            )}
        </div>
    );
}
