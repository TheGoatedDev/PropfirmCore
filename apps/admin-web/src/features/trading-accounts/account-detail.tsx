import {
    byUrl,
    errorMessage,
    failTradingAccount,
    fetchAll,
    getFirmQueryKey,
    getTradingAccountQueryOptions,
    listTradingAccountBreaches,
    listTradingAccountBreachesQueryKey,
    listTradingAccountFills,
    listTradingAccountFillsQueryKey,
    listTradingAccountSnapshots,
    listTradingAccountSnapshotsQueryKey,
    passTradingAccount,
    reactivateTradingAccount,
    resyncTradingAccountRuleset,
} from "@propfirmcore/api-client";
import { snapshotFromWire } from "@propfirmcore/contracts/ingest";
import type { TradingAccountWire } from "@propfirmcore/contracts/trading-accounts";
import { tradingAccountFromWire } from "@propfirmcore/contracts/trading-accounts";
import { Badge } from "@propfirmcore/ui/components/badge";
import { Button } from "@propfirmcore/ui/components/button";
import {
    Card,
    CardContent,
    CardHeader,
    CardTitle,
} from "@propfirmcore/ui/components/card";
import type { ChartReference } from "@propfirmcore/ui/components/chart";
import {
    ChartCard,
    LineChart,
    ReferenceLegend,
} from "@propfirmcore/ui/components/chart";
import { useConfirm } from "@propfirmcore/ui/components/confirm-dialog";
import { DescriptionList } from "@propfirmcore/ui/components/description-list";
import {
    EmptyNote,
    PageSection,
} from "@propfirmcore/ui/components/page-section";
import { useShowMore } from "@propfirmcore/ui/components/show-more";
import { toast } from "@propfirmcore/ui/components/sonner";
import { StatusBadge } from "@propfirmcore/ui/components/status-badge";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@propfirmcore/ui/components/table";
import {
    formatAmount,
    formatDateTime,
    formatEnum,
    formatPercent,
} from "@propfirmcore/ui/lib/format";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { CircleCheck, CircleX, RefreshCw, RotateCcw } from "lucide-react";
import { useCallback } from "react";
import { fetchFirm } from "@/features/firm/firm-api.ts";
import { KycCheck, KycStatus } from "@/features/kyc/kyc-status.tsx";
import {
    failConfirm,
    reactivateConfirm,
} from "@/features/trading-accounts/trading-accounts-table.tsx";
import { useCan } from "@/hooks/use-access.ts";
import { useUi } from "@/hooks/use-ui.ts";

interface Fill {
    externalId: string;
    price: number;
    qty: number;
    side: string;
    symbol: string;
    ts: string;
}
interface Snapshot {
    balance: number;
    equity: number;
    externalId: string;
    ts: string;
}

const actionCalls = {
    pass: passTradingAccount,
    fail: failTradingAccount,
    reactivate: reactivateTradingAccount,
    resync: resyncTradingAccountRuleset,
};
const actionToasts = {
    pass: "Account passed",
    fail: "Account failed",
    reactivate: "Account reactivated",
    resync: "Ruleset resynced",
};
type AccountAction = keyof typeof actionCalls;

const formatTime = (t: number) => format(t, "MMM d, HH:mm");

function targetHeadroom(profitTarget: number, equity: number, target: number) {
    if (profitTarget <= 0) {
        return "No target";
    }
    if (equity >= target) {
        return "Reached";
    }
    return `${formatAmount(target - equity)} to go`;
}

function chartReferences(
    target: number | undefined,
    dailyFloor: number,
    floor: number
): ChartReference[] {
    return [
        ...(target === undefined
            ? []
            : [
                  {
                      key: "target",
                      label: "Profit target",
                      value: target,
                      color: "var(--chart-passed)",
                  },
              ]),
        {
            key: "daily",
            label: "Daily floor",
            value: dailyFloor,
            color: "var(--chart-warn)",
        },
        {
            key: "floor",
            label: "Max drawdown floor",
            value: floor,
            color: "var(--chart-failed)",
        },
    ];
}

function ruleRowsFor(
    acc: ReturnType<typeof tradingAccountFromWire>,
    limits: { target: number; floor: number; dailyFloor: number },
    warnings: number
): {
    rule: string;
    limit: string;
    threshold: string;
    now: string;
    headroom: string;
}[] {
    const r = acc.ruleset;
    const { target, floor, dailyFloor } = limits;
    const above = (v: number, limit: number) =>
        v >= limit ? `${formatAmount(v - limit)} above` : "Breached";
    return [
        {
            rule: "Profit target",
            limit: formatPercent(r.profitTarget),
            threshold: r.profitTarget > 0 ? formatAmount(target) : "—",
            now: formatAmount(acc.equity),
            headroom: targetHeadroom(r.profitTarget, acc.equity, target),
        },
        {
            rule: "Max drawdown",
            limit: formatPercent(r.maxDrawdown),
            threshold: formatAmount(floor),
            now: formatAmount(acc.equity),
            headroom: above(acc.equity, floor),
        },
        {
            rule: "Daily drawdown",
            limit: formatPercent(r.dailyDrawdown),
            threshold: formatAmount(dailyFloor),
            now: formatAmount(acc.equity),
            headroom: above(acc.equity, dailyFloor),
        },
        {
            rule: "Min trading days",
            limit: String(r.minTradingDays),
            threshold: "—",
            now: String(acc.tradingDays.length),
            headroom:
                acc.tradingDays.length >= r.minTradingDays
                    ? "Met"
                    : `${r.minTradingDays - acc.tradingDays.length} to go`,
        },
        ...(r.maxWarnings === undefined
            ? []
            : [
                  {
                      rule: "Max warnings",
                      limit: String(r.maxWarnings),
                      threshold: "—",
                      now: String(warnings),
                      headroom:
                          warnings < r.maxWarnings
                              ? `${r.maxWarnings - warnings} left`
                              : "Reached",
                  },
              ]),
    ];
}

function AccountActions({
    status,
    pending,
    onAct,
}: {
    status: string;
    pending: boolean;
    onAct: (action: AccountAction) => void;
}) {
    const confirm = useConfirm();
    const can = useCan();
    const active = status === "active";
    const resync = useCallback(() => onAct("resync"), [onAct]);
    const pass = useCallback(() => onAct("pass"), [onAct]);
    const reactivate = useCallback(async () => {
        if (await confirm(reactivateConfirm)) {
            onAct("reactivate");
        }
    }, [confirm, onAct]);
    const fail = useCallback(async () => {
        if (await confirm(failConfirm)) {
            onAct("fail");
        }
    }, [confirm, onAct]);
    return (
        <div className="flex flex-wrap items-center gap-2">
            {can("tradingAccount", "resync") && (
                <Button
                    data-testid="account-resync"
                    disabled={pending}
                    onClick={resync}
                    variant="outline"
                >
                    <RefreshCw />
                    Resync ruleset
                </Button>
            )}
            {can("tradingAccount", "pass") && (
                <Button
                    data-testid="account-pass"
                    disabled={!active || pending}
                    onClick={pass}
                    variant="outline"
                >
                    <CircleCheck />
                    Pass
                </Button>
            )}
            {status === "failed"
                ? can("tradingAccount", "reactivate") && (
                      <Button
                          data-testid="account-reactivate"
                          disabled={pending}
                          onClick={reactivate}
                          variant="outline"
                      >
                          <RotateCcw />
                          Reactivate
                      </Button>
                  )
                : can("tradingAccount", "fail") && (
                      <Button
                          data-testid="account-fail"
                          disabled={!active || pending}
                          onClick={fail}
                          variant="destructive"
                      >
                          <CircleX />
                          Fail
                      </Button>
                  )}
        </div>
    );
}

function Figure({
    label,
    value,
    detail,
}: {
    label: string;
    value: string;
    detail: string;
}) {
    return (
        <div className="space-y-1">
            <div className="text-muted-foreground text-sm">{label}</div>
            <div className="text-2xl font-semibold tracking-tight">{value}</div>
            <div className="text-muted-foreground text-sm">{detail}</div>
        </div>
    );
}

export function AccountDetail({ id }: { id: string }) {
    const setError = useUi((s) => s.setError);
    const qc = useQueryClient();

    const account = useQuery({
        ...getTradingAccountQueryOptions({ path: { id } }),
        // The server fills schema defaults the generated type leaves optional.
        select: (data) =>
            tradingAccountFromWire(data as typeof data & TradingAccountWire),
    });
    const breaches = useQuery({
        queryKey: listTradingAccountBreachesQueryKey({ path: { id } }),
        queryFn: () =>
            fetchAll((cursor) =>
                listTradingAccountBreaches({
                    path: { id },
                    query: { limit: 200, cursor },
                })
            ),
    });
    const fills = useQuery({
        queryKey: listTradingAccountFillsQueryKey({ path: { id } }),
        queryFn: () =>
            fetchAll((cursor) =>
                listTradingAccountFills({
                    path: { id },
                    query: { limit: 200, cursor },
                })
            ),
    });
    const snapshots = useQuery({
        queryKey: listTradingAccountSnapshotsQueryKey({ path: { id } }),
        queryFn: () =>
            fetchAll(
                (cursor) =>
                    listTradingAccountSnapshots({
                        path: { id },
                        query: { limit: 200, cursor },
                    })
                // Money is minor units on the wire; display works in major.
            ).then((rows) => rows.map(snapshotFromWire)),
    });
    const firm = useQuery({ queryKey: getFirmQueryKey(), queryFn: fetchFirm });

    const act = useMutation({
        mutationFn: async (action: AccountAction) => {
            await actionCalls[action]({ path: { id } });
        },
        onSuccess: async (_, action) => {
            setError(null);
            toast.success(actionToasts[action]);
            await qc.invalidateQueries({
                predicate: byUrl("/trading-accounts"),
            });
        },
        onError: (error) => setError(errorMessage(error, "Action failed")),
    });

    // ISO timestamps sort lexically; newest first.
    const recentFills = [...(fills.data ?? [])].sort((a, b) =>
        b.ts.localeCompare(a.ts)
    );
    const recentSnapshots = [...(snapshots.data ?? [])].sort((a, b) =>
        b.ts.localeCompare(a.ts)
    );

    if (account.isError) {
        return <EmptyNote>Trading account not found.</EmptyNote>;
    }
    if (!account.data) {
        return <EmptyNote>Loading…</EmptyNote>;
    }

    const acc = account.data;
    const product = firm.data?.products.find((p) => p.id === acc.productId);
    const phase = product?.phases[acc.phaseIndex];
    const r = acc.ruleset;
    const start = acc.startBalance;
    const pnl = acc.equity - start;
    const target = start * (1 + r.profitTarget);
    const floor = start * (1 - r.maxDrawdown);
    const dailyFloor = acc.dailyStartEquity - start * r.dailyDrawdown;
    const warnings = (breaches.data ?? []).filter(
        (b) => b.severity === "warn"
    ).length;
    const currency = (firm.data?.checkout.currency ?? "").toUpperCase();

    const references = chartReferences(
        r.profitTarget > 0 ? target : undefined,
        dailyFloor,
        floor
    );
    const equityPoints = [...(snapshots.data ?? [])]
        .map((s) => ({ t: Date.parse(s.ts), value: s.equity }))
        .filter((p) => Number.isFinite(p.t))
        .sort((x, y) => x.t - y.t);

    const ruleRows = ruleRowsFor(acc, { target, floor, dailyFloor }, warnings);

    return (
        <div className="space-y-6">
            <header className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-semibold">
                            {product?.name ?? acc.productId}
                        </h2>
                        <StatusBadge
                            data-testid="account-detail-status"
                            status={acc.status}
                        />
                        {phase ? (
                            <Badge variant="outline">
                                Phase {acc.phaseIndex + 1} of{" "}
                                {product?.phases.length} ·{" "}
                                {formatEnum(phase.kind)}
                            </Badge>
                        ) : null}
                    </div>
                    <p className="text-muted-foreground truncate font-mono text-xs">
                        {acc.id}
                    </p>
                </div>
                <AccountActions
                    onAct={act.mutate}
                    pending={act.isPending}
                    status={acc.status}
                />
            </header>

            <Card>
                <CardContent className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
                    <Figure
                        detail={`${currency} sim`}
                        label="Equity"
                        value={formatAmount(acc.equity)}
                    />
                    <Figure
                        detail={`${pnl >= 0 ? "+" : "−"}${formatPercent(Math.abs(pnl) / start)} of ${formatAmount(start)}`}
                        label="P&L since start"
                        value={`${pnl >= 0 ? "+" : "−"}${formatAmount(Math.abs(pnl))}`}
                    />
                    <Figure
                        detail={`Day started at ${formatAmount(acc.dailyStartEquity)}`}
                        label="Balance"
                        value={formatAmount(acc.balance)}
                    />
                    <Figure
                        detail={`of ${r.minTradingDays} required`}
                        label="Trading days"
                        value={String(acc.tradingDays.length)}
                    />
                </CardContent>
            </Card>

            <div className="grid gap-4 lg:grid-cols-3">
                <ChartCard
                    chart={
                        equityPoints.length > 1 ? (
                            <LineChart
                                formatTime={formatTime}
                                formatValue={formatAmount}
                                label="Equity"
                                points={equityPoints}
                                references={references}
                                title="Equity over time"
                            />
                        ) : (
                            <EmptyNote>
                                Not enough snapshots to chart yet.
                            </EmptyNote>
                        )
                    }
                    className="lg:col-span-2"
                    description="Every snapshot from the broker, with the rule limits for this phase."
                    legend={
                        <ReferenceLegend
                            formatValue={formatAmount}
                            references={references}
                        />
                    }
                    table={{
                        columns: ["Time", "Equity"],
                        rows: [...equityPoints]
                            .reverse()
                            .slice(0, 200)
                            .map((p) => [
                                formatDateTime(new Date(p.t).toISOString()),
                                formatAmount(p.value),
                            ]),
                    }}
                    title="Equity"
                />
                <Card>
                    <CardHeader>
                        <CardTitle>Details</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <DescriptionList
                            items={[
                                ["User", acc.userId],
                                ["Broker", acc.brokerId],
                                ["Broker login", acc.brokerLogin],
                                [
                                    "KYC",
                                    acc.kyc ? (
                                        <KycStatus key="kyc" kyc={acc.kyc} />
                                    ) : (
                                        "Not verified"
                                    ),
                                ],
                                [
                                    "KYC check",
                                    acc.kyc?.kycProviderRef ? (
                                        <KycCheck
                                            key="kyc-check"
                                            kyc={acc.kyc}
                                        />
                                    ) : null,
                                ],
                                ["Start balance", formatAmount(start)],
                                ["Peak equity", formatAmount(acc.peakEquity)],
                            ]}
                        />
                    </CardContent>
                </Card>
            </div>

            <PageSection title="Rules">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>Rule</TableHead>
                            <TableHead className="text-right">Limit</TableHead>
                            <TableHead className="text-right">
                                Threshold
                            </TableHead>
                            <TableHead className="text-right">Now</TableHead>
                            <TableHead className="text-right">
                                Headroom
                            </TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {ruleRows.map((row) => (
                            <TableRow key={row.rule}>
                                <TableCell>{row.rule}</TableCell>
                                <TableCell className="text-right">
                                    {row.limit}
                                </TableCell>
                                <TableCell className="text-right">
                                    {row.threshold}
                                </TableCell>
                                <TableCell className="text-right">
                                    {row.now}
                                </TableCell>
                                <TableCell
                                    className={
                                        row.headroom === "Breached"
                                            ? "text-destructive text-right font-medium"
                                            : "text-right"
                                    }
                                >
                                    {row.headroom}
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            </PageSection>
            <PageSection title="Breaches">
                {breaches.data?.length === 0 ? (
                    <EmptyNote data-testid="account-breaches-empty">
                        No warnings or flags.
                    </EmptyNote>
                ) : (
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Severity</TableHead>
                                <TableHead>Rule</TableHead>
                                <TableHead>Phase</TableHead>
                                <TableHead>Subject</TableHead>
                                <TableHead>Time</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {(breaches.data ?? []).map((b) => (
                                <TableRow
                                    key={`${b.phaseIndex}-${b.ruleId}-${b.subjectId}-${b.ts}`}
                                >
                                    <TableCell>
                                        <StatusBadge status={b.severity} />
                                    </TableCell>
                                    <TableCell>
                                        {formatEnum(b.ruleId)}
                                    </TableCell>
                                    <TableCell>{b.phaseIndex + 1}</TableCell>
                                    <TableCell>{b.subjectId}</TableCell>
                                    <TableCell>
                                        {formatDateTime(b.ts)}
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                )}
            </PageSection>
            <FillsSection fills={recentFills} />
            <SnapshotsSection snapshots={recentSnapshots} />
        </div>
    );
}

function FillsSection({ fills }: { fills: Fill[] }) {
    const { visible, footer } = useShowMore(fills);
    return (
        <PageSection title="Fills">
            {fills.length === 0 ? (
                <EmptyNote>No fills yet.</EmptyNote>
            ) : (
                <div>
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Symbol</TableHead>
                                <TableHead>Side</TableHead>
                                <TableHead className="text-right">
                                    Qty
                                </TableHead>
                                <TableHead className="text-right">
                                    Price
                                </TableHead>
                                <TableHead>Time</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {visible.map((f) => (
                                <TableRow key={f.externalId}>
                                    <TableCell>{f.symbol}</TableCell>
                                    <TableCell>{formatEnum(f.side)}</TableCell>
                                    <TableCell className="text-right">
                                        {f.qty}
                                    </TableCell>
                                    <TableCell className="text-right">
                                        {f.price}
                                    </TableCell>
                                    <TableCell>
                                        {formatDateTime(f.ts)}
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                    {footer}
                </div>
            )}
        </PageSection>
    );
}

function SnapshotsSection({ snapshots }: { snapshots: Snapshot[] }) {
    const { visible, footer } = useShowMore(snapshots);
    return (
        <PageSection title="Snapshots">
            {snapshots.length === 0 ? (
                <EmptyNote>No snapshots yet.</EmptyNote>
            ) : (
                <div>
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead className="text-right">
                                    Equity
                                </TableHead>
                                <TableHead className="text-right">
                                    Balance
                                </TableHead>
                                <TableHead>Time</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {visible.map((s) => (
                                <TableRow key={s.externalId}>
                                    <TableCell className="text-right">
                                        {formatAmount(s.equity)}
                                    </TableCell>
                                    <TableCell className="text-right">
                                        {formatAmount(s.balance)}
                                    </TableCell>
                                    <TableCell>
                                        {formatDateTime(s.ts)}
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                    {footer}
                </div>
            )}
        </PageSection>
    );
}
