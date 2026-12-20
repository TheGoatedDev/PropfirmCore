import { zodResolver } from "@hookform/resolvers/zod";
import {
    createPayout,
    errorMessage,
    fetchAll,
    getTradingAccountQueryKey,
    getTradingAccountQueryOptions,
    listProductsQueryOptions,
    listTradingAccountBreaches,
    listTradingAccountBreachesQueryKey,
    listTradingAccountFills,
    listTradingAccountFillsQueryKey,
    listTradingAccountPayouts,
    listTradingAccountPayoutsQueryKey,
    listTradingAccountSnapshots,
    listTradingAccountSnapshotsQueryKey,
    problemOf,
} from "@propfirmcore/api-client";
import { snapshotFromWire } from "@propfirmcore/contracts/ingest";
import { fromMinor, toMinor } from "@propfirmcore/contracts/shared";
import type { TradingAccountWire } from "@propfirmcore/contracts/trading-accounts";
import { tradingAccountFromWire } from "@propfirmcore/contracts/trading-accounts";
import { Button } from "@propfirmcore/ui/components/button";
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from "@propfirmcore/ui/components/card";
import { DescriptionList } from "@propfirmcore/ui/components/description-list";
import {
    Form,
    FormField,
    FormItem,
    FormLabel,
    FormMessage,
} from "@propfirmcore/ui/components/form";
import { Input } from "@propfirmcore/ui/components/input";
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
import type {
    ControllerFieldState,
    ControllerRenderProps,
} from "react-hook-form";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { KycNotice } from "@/features/kyc/kyc-banner.tsx";
import { useLiveMe } from "@/features/kyc/use-me.ts";
import { useUi } from "@/hooks/use-ui.ts";
import { idempotent } from "@/lib/api.ts";
import { requestPayoutFormSchema } from "./payout-form.ts";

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

const ruleLabels: Record<string, string> = {
    weekend: "Weekend",
    maxLot: "Max lot",
    consistency: "Consistency",
};

function renderAmount({
    field,
    fieldState,
}: {
    field: ControllerRenderProps<
        z.input<typeof requestPayoutFormSchema>,
        "amount"
    >;
    fieldState: ControllerFieldState;
}) {
    return (
        <FormItem>
            <FormLabel htmlFor="amount">Payout amount</FormLabel>
            <Input
                aria-invalid={fieldState.invalid || undefined}
                id="amount"
                min="0"
                step="any"
                type="number"
                {...field}
                value={String(field.value ?? "")}
            />
            <FormMessage>{fieldState.error?.message}</FormMessage>
        </FormItem>
    );
}

export function AccountDetail({ id }: { id: string }) {
    const setError = useUi((s) => s.setError);
    const me = useLiveMe();
    const qc = useQueryClient();

    const account = useQuery({
        ...getTradingAccountQueryOptions({ path: { id } }),
        // The server fills schema defaults the generated type leaves optional.
        select: (data) =>
            tradingAccountFromWire(data as typeof data & TradingAccountWire),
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
    const payouts = useQuery({
        queryKey: listTradingAccountPayoutsQueryKey({ path: { id } }),
        queryFn: () =>
            fetchAll((cursor) =>
                listTradingAccountPayouts({
                    path: { id },
                    query: { limit: 200, cursor },
                })
            ),
    });
    const warnings = useQuery({
        queryKey: listTradingAccountBreachesQueryKey({ path: { id } }),
        queryFn: () =>
            fetchAll((cursor) =>
                listTradingAccountBreaches({
                    path: { id },
                    query: { limit: 200, cursor },
                })
            ),
    });
    const products = useQuery({
        ...listProductsQueryOptions(),
        select: (data) => data.data,
    });

    const payoutForm = useForm<
        z.input<typeof requestPayoutFormSchema>,
        unknown,
        z.output<typeof requestPayoutFormSchema>
    >({
        resolver: zodResolver(requestPayoutFormSchema),
        defaultValues: { amount: "" },
    });

    const requestPayout = useMutation({
        mutationFn: async (amount: number) => {
            const currency = account.data?.currency ?? "USD";
            await createPayout({
                path: { id },
                headers: idempotent(),
                body: { amount: toMinor(amount, currency) },
            });
        },
        onSuccess: async () => {
            toast.success("Payout requested");
            await Promise.all([
                qc.invalidateQueries({
                    queryKey: listTradingAccountPayoutsQueryKey({
                        path: { id },
                    }),
                }),
                qc.invalidateQueries({
                    queryKey: getTradingAccountQueryKey({ path: { id } }),
                }),
            ]);
        },
        onError: (error) => setError(errorMessage(error, "Payout failed")),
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
    const product = products.data?.find((p) => p.id === acc.productId);
    const phase = product?.phases[acc.phaseIndex];
    const funded = acc.status === "active" && phase?.kind === "funded";

    const warned = warnings.data ?? [];
    const max = acc.ruleset.maxWarnings;

    const rules: [string, string][] = [
        ["Profit target", formatPercent(acc.ruleset.profitTarget)],
        ["Max drawdown", formatPercent(acc.ruleset.maxDrawdown)],
        ["Daily drawdown", formatPercent(acc.ruleset.dailyDrawdown)],
        ["Min trading days", String(acc.ruleset.minTradingDays)],
    ];
    if (max !== undefined) {
        rules.push(["Max warnings", String(max)]);
    }

    function submitPayout(input: z.output<typeof requestPayoutFormSchema>) {
        setError(null);
        requestPayout.mutate(input.amount);
    }

    return (
        <div className="space-y-6">
            <Card>
                <CardHeader>
                    <CardTitle className="flex flex-wrap items-center gap-2">
                        {product?.name ?? acc.productId}
                        <StatusBadge status={acc.status} />
                    </CardTitle>
                    <CardDescription>
                        {phase
                            ? `Phase ${acc.phaseIndex + 1} of ${product?.phases.length}: ${phase.name}`
                            : `Phase ${acc.phaseIndex + 1}`}
                    </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-6 md:grid-cols-2">
                    <DescriptionList
                        items={[
                            ["Equity", formatAmount(acc.equity)],
                            ["Balance", formatAmount(acc.balance)],
                            ["Start balance", formatAmount(acc.startBalance)],
                            [
                                "Trading days",
                                `${acc.tradingDays.length} of ${acc.ruleset.minTradingDays}`,
                            ],
                        ]}
                    />
                    <DescriptionList
                        items={[
                            ["Broker", acc.brokerId],
                            ["Login", acc.brokerLogin],
                            ["Password", acc.brokerPassword],
                            ["Account ID", acc.id],
                        ]}
                    />
                </CardContent>
            </Card>
            <PageSection title="Ruleset">
                <DescriptionList items={rules} />
            </PageSection>
            <PageSection title="Warnings">
                <p
                    className="text-muted-foreground text-sm"
                    data-testid="account-warnings-count"
                >
                    {max === undefined
                        ? `${warned.length} ${warned.length === 1 ? "warning" : "warnings"}`
                        : `${warned.length} of ${max} warnings`}
                </p>
                {warned.length > 0 ? (
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Rule</TableHead>
                                <TableHead>Phase</TableHead>
                                <TableHead>Time</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {warned.map((w, i) => (
                                <TableRow
                                    data-testid={`account-warning-${i}`}
                                    key={`${w.phaseIndex}-${w.ruleId}-${w.subjectId}`}
                                >
                                    <TableCell>
                                        {ruleLabels[w.ruleId] ??
                                            formatEnum(w.ruleId)}
                                    </TableCell>
                                    <TableCell>{w.phaseIndex + 1}</TableCell>
                                    <TableCell>
                                        {formatDateTime(w.ts)}
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                ) : null}
            </PageSection>
            <PageSection title="Payouts">
                {funded ? (
                    <Form {...payoutForm}>
                        <form
                            className="flex items-end gap-3"
                            noValidate
                            onSubmit={payoutForm.handleSubmit(submitPayout)}
                        >
                            <FormField
                                control={payoutForm.control}
                                name="amount"
                                render={renderAmount}
                            />
                            <Button
                                disabled={requestPayout.isPending}
                                type="submit"
                            >
                                Request
                            </Button>
                        </form>
                    </Form>
                ) : null}
                {problemOf(requestPayout.error)?.code === "kyc_required" ? (
                    <KycNotice
                        me={me}
                        testId="kyc-inline"
                        title="Verify your identity to request a payout"
                    />
                ) : null}
                {(payouts.data ?? []).length === 0 ? (
                    <EmptyNote>No payouts yet.</EmptyNote>
                ) : (
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>ID</TableHead>
                                <TableHead className="text-right">
                                    Amount
                                </TableHead>
                                <TableHead>Status</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {(payouts.data ?? []).map((p) => (
                                <TableRow key={p.id}>
                                    <TableCell>{p.id}</TableCell>
                                    <TableCell className="text-right">
                                        {formatAmount(
                                            fromMinor(p.amount, p.currency)
                                        )}
                                    </TableCell>
                                    <TableCell>
                                        <StatusBadge status={p.status} />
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
