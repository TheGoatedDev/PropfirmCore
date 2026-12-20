import {
    approvePayout,
    byUrl,
    errorMessage,
    fetchAll,
    listPayouts,
    listPayoutsQueryKey,
    payPayout,
    rejectPayout,
} from "@propfirmcore/api-client";
import { payoutStatuses } from "@propfirmcore/contracts/payouts";
import { fromMinor } from "@propfirmcore/contracts/shared";
import { buttonVariants } from "@propfirmcore/ui/components/button";
import { useConfirm } from "@propfirmcore/ui/components/confirm-dialog";
import type {
    ColumnFiltersState,
    DataTableRowAction,
    PaginationState,
} from "@propfirmcore/ui/components/data-table";
import {
    createDataTableColumnHelper,
    DataTable,
} from "@propfirmcore/ui/components/data-table";
import { toast } from "@propfirmcore/ui/components/sonner";
import { StatusBadge } from "@propfirmcore/ui/components/status-badge";
import { formatAmount, formatEnum } from "@propfirmcore/ui/lib/format";
import type { SearchPatch } from "@propfirmcore/ui/lib/table-search";
import {
    applySearch,
    tableSearchDefaults,
    tableSearchSchema,
} from "@propfirmcore/ui/lib/table-search";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import {
    Banknote,
    Check,
    Download,
    SquareMousePointer,
    TriangleAlert,
    X,
} from "lucide-react";
import { useCallback, useMemo } from "react";
import { z } from "zod";
import { useCan } from "@/hooks/use-access.ts";
import { useUi } from "@/hooks/use-ui.ts";
import { idempotent } from "@/lib/api.ts";

type Updater<T> = T | ((old: T) => T);

interface Row {
    amount: number;
    currency: string;
    destination: { kind: string; label: string; holderName: string } | null;
    id: string;
    needsAttention: boolean;
    providerRef: string | null;
    rail: string | null;
    reason: string | null;
    status: string;
    traderName: string;
    tradingAccountId: string;
}

const col = createDataTableColumnHelper<Row>();
export const payoutSearchSchema = tableSearchSchema.extend({
    status: z.enum(payoutStatuses).optional().catch(undefined),
});
export const payoutSearchDefaults = {
    ...tableSearchDefaults,
} as const;
type PayoutSearch = z.infer<typeof payoutSearchSchema>;
const route = getRouteApi("/_app/payouts");

const payoutCalls = {
    approve: approvePayout,
    reject: rejectPayout,
    pay: payPayout,
} as const;
const payoutToasts: Record<string, string> = {
    approved: "Payout approved",
    rejected: "Payout rejected",
    paid: "Payout paid",
    sending: "Payout sent to the rail",
};

const spaces = /\s+/gu;
const sameName = (a: string, b: string) =>
    a.trim().replace(spaces, " ").toLowerCase() ===
    b.trim().replace(spaces, " ").toLowerCase();

/** Masked destination, with the holder name beside the trader's account name. */
function DestinationCell({ row }: { row: Row }) {
    const d = row.destination;
    if (!d) {
        return <span className="text-muted-foreground">By hand</span>;
    }
    const differs = !sameName(d.holderName, row.traderName);
    return (
        <span className="block space-y-0.5">
            <span className="block font-mono">{d.label}</span>
            <span
                className="text-muted-foreground flex items-center gap-1 text-xs"
                data-testid={`payout-holder-${row.id}`}
            >
                {differs ? (
                    <TriangleAlert
                        aria-label="Holder name differs from the account name"
                        className="text-warning size-3.5"
                    />
                ) : null}
                {d.holderName}
                {differs ? ` · account: ${row.traderName}` : ""}
            </span>
        </span>
    );
}

/** Status, plus the rail and its reference once a rail has the payout. */
function StatusCell({ row }: { row: Row }) {
    return (
        <span className="block space-y-0.5">
            <StatusBadge
                data-testid={`payout-status-${row.id}`}
                status={row.status}
            />
            {row.rail ? (
                <span
                    className="text-muted-foreground block text-xs"
                    data-testid={`payout-rail-${row.id}`}
                >
                    {formatEnum(row.rail)}
                    {row.providerRef ? (
                        <span className="font-mono"> · {row.providerRef}</span>
                    ) : null}
                </span>
            ) : null}
            {row.needsAttention ? (
                <span
                    className="text-warning flex items-center gap-1 text-xs font-medium"
                    data-testid={`payout-attention-${row.id}`}
                >
                    <TriangleAlert aria-hidden className="size-3.5" />
                    Needs attention: no rail answer in 72h
                </span>
            ) : null}
        </span>
    );
}

export function PayoutsTable() {
    const setError = useUi((s) => s.setError);
    const confirm = useConfirm();
    const can = useCan();
    const qc = useQueryClient();
    const _navigate = useNavigate();
    const search = route.useSearch();
    const { q, status, pageSize } = search;
    const page = search.page - 1;
    const navigate = route.useNavigate();
    const setSearch = useCallback(
        (patch: SearchPatch<PayoutSearch>) =>
            navigate({
                search: (prev) => applySearch(prev, patch),
                replace: true,
            }),
        [navigate]
    );
    const pagination: PaginationState = useMemo(
        () => ({ pageIndex: page, pageSize }),
        [page, pageSize]
    );
    const columnFilters: ColumnFiltersState = status
        ? [{ id: "status", value: status }]
        : [];

    const payouts = useQuery({
        queryKey: listPayoutsQueryKey(),
        queryFn: () =>
            fetchAll((cursor) =>
                listPayouts({ query: { limit: 200, cursor } })
            ),
    });
    const act = useMutation({
        mutationFn: async (input: {
            id: string;
            action: "approve" | "reject" | "pay";
        }) => {
            const call = payoutCalls[input.action];
            return await call({
                path: { id: input.id },
                headers: idempotent(),
            });
        },
        onSuccess: async (payout) => {
            toast.success(payoutToasts[payout.status] ?? "Payout updated");
            await qc.invalidateQueries({ predicate: byUrl("/payouts") });
        },
        onError: (error) => setError(errorMessage(error, "Action failed")),
    });

    const rows = useMemo(() => {
        const needle = q.trim().toLowerCase();
        return (payouts.data ?? []).filter((p) => {
            if (status && p.status !== status) {
                return false;
            }
            if (
                needle &&
                !p.id.toLowerCase().includes(needle) &&
                !p.tradingAccountId.toLowerCase().includes(needle)
            ) {
                return false;
            }
            return true;
        });
    }, [payouts.data, q, status]);

    const pageRows = rows.slice(
        pagination.pageIndex * pagination.pageSize,
        pagination.pageIndex * pagination.pageSize + pagination.pageSize
    );

    const run = useCallback(
        (id: string, action: "approve" | "reject" | "pay") => {
            setError(null);
            act.mutate({ id, action });
        },
        [act, setError]
    );

    const onColumnFiltersChange = useCallback(
        (updater: Updater<ColumnFiltersState>) => {
            const next =
                typeof updater === "function"
                    ? updater(columnFilters)
                    : updater;
            const v = next.find((f) => f.id === "status")?.value;
            void setSearch({
                status: payoutStatuses.find((s) => s === v) ?? null,
                page: 0,
            });
        },
        [columnFilters, setSearch]
    );
    const onFilterChange = useCallback(
        (v: string) => {
            void setSearch({ q: v, page: 0 });
        },
        [setSearch]
    );
    const onPaginationChange = useCallback(
        (updater: Updater<PaginationState>) => {
            const next =
                typeof updater === "function" ? updater(pagination) : updater;
            void setSearch({
                page: next.pageIndex,
                pageSize: next.pageSize,
            });
        },
        [pagination, setSearch]
    );
    const rowActions = useCallback(
        (row: Row): DataTableRowAction[] => [
            {
                label: "Inspect account",
                icon: <SquareMousePointer />,
                testId: `payout-inspect-${row.id}`,
                hidden: !can("tradingAccount", "read"),
                onSelect: () =>
                    void navigate({
                        to: "/trading-accounts/$id",
                        params: { id: row.tradingAccountId },
                    }),
            },
            {
                label:
                    row.status === "withdrawing" ? "Retry withdraw" : "Approve",
                icon: <Check />,
                testId: `payout-approve-${row.id}`,
                hidden: !can("payout", "approve"),
                // Approving a withdrawing payout finishes its money move.
                disabled:
                    row.status !== "pending" && row.status !== "withdrawing",
                onSelect: () => run(row.id, "approve"),
            },
            {
                label: "Pay",
                icon: <Banknote />,
                testId: `payout-pay-${row.id}`,
                hidden: !can("payout", "pay"),
                disabled: row.status !== "approved",
                onSelect: () => run(row.id, "pay"),
            },
            {
                label: "Reject",
                icon: <X />,
                variant: "destructive",
                testId: `payout-reject-${row.id}`,
                hidden: !can("payout", "reject"),
                disabled:
                    row.status !== "pending" &&
                    row.status !== "approved" &&
                    row.status !== "withdrawing",
                onSelect: async () => {
                    const ok = await confirm({
                        title: `Reject this payout of ${formatAmount(fromMinor(row.amount, row.currency))}?`,
                        description:
                            "The trader can request a new payout. A rejected payout cannot be approved later.",
                        confirmLabel: "Reject payout",
                        variant: "destructive",
                    });
                    if (ok) {
                        run(row.id, "reject");
                    }
                },
            },
        ],
        [can, confirm, navigate, run]
    );

    return (
        <DataTable
            actions={
                can("payout", "pay") && (
                    // A plain link: the browser saves the CSV from Content-Disposition.
                    <a
                        className={buttonVariants({ variant: "outline" })}
                        data-testid="export-approved-payouts"
                        download
                        href="/api/v1/payouts/export"
                    >
                        <Download />
                        Export approved
                    </a>
                )
            }
            columnFilters={columnFilters}
            columns={col.columns([
                col.accessor("id", { header: "ID", enableSorting: false }),
                col.accessor("tradingAccountId", {
                    header: "Trading account",
                    enableSorting: false,
                }),
                col.accessor("destination", {
                    header: "Destination",
                    enableSorting: false,
                    cell: ({ row }) => <DestinationCell row={row.original} />,
                }),
                col.accessor("amount", {
                    header: () => (
                        <span className="block text-right">Amount</span>
                    ),
                    enableSorting: false,
                    cell: ({ row }) => (
                        <span className="block text-right">
                            {formatAmount(
                                fromMinor(
                                    row.original.amount,
                                    row.original.currency
                                )
                            )}
                        </span>
                    ),
                }),
                col.accessor("status", {
                    header: "Status",
                    enableSorting: false,
                    meta: {
                        filter: {
                            variant: "select",
                            options: payoutStatuses.map((s) => ({
                                label: formatEnum(s),
                                value: s,
                            })),
                        },
                    },
                    cell: ({ row }) => <StatusCell row={row.original} />,
                }),
                col.accessor("reason", {
                    header: "Reason",
                    enableSorting: false,
                    cell: ({ row }) =>
                        row.original.reason
                            ? formatEnum(row.original.reason)
                            : "—",
                }),
            ])}
            data={pageRows}
            empty="No payouts."
            filter={q}
            loading={payouts.isFetching || act.isPending}
            onColumnFiltersChange={onColumnFiltersChange}
            onFilterChange={onFilterChange}
            onPaginationChange={onPaginationChange}
            pagination={pagination}
            placeholder="Search by payout or account ID…"
            rowActions={rowActions}
            total={rows.length}
        />
    );
}
