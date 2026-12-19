import {
    byUrl,
    completePayment,
    errorMessage,
    fetchAll,
    getFirmQueryKey,
    listPayments,
    listPaymentsQueryKey,
    refundPayment,
} from "@propfirmcore/api-client";
import { paymentStatuses } from "@propfirmcore/contracts/checkout";
import { fromMinor } from "@propfirmcore/contracts/shared";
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
import { CircleCheck, SquareMousePointer, Undo2 } from "lucide-react";
import { useCallback, useMemo } from "react";
import { z } from "zod";
import { fetchFirm } from "@/features/firm/firm-api.ts";
import { useCan } from "@/hooks/use-access.ts";
import { useUi } from "@/hooks/use-ui.ts";
import { idempotent } from "@/lib/api.ts";

type Updater<T> = T | ((old: T) => T);

interface Row {
    amount: number;
    brokerId: string;
    currency: string;
    id: string;
    productId: string;
    productName?: string;
    provider: string;
    status: string;
    tradingAccountId: string | null;
    userId: string;
}

const col = createDataTableColumnHelper<Row>();
export const paymentSearchSchema = tableSearchSchema.extend({
    status: z.enum(paymentStatuses).optional().catch(undefined),
});
export const paymentSearchDefaults = {
    ...tableSearchDefaults,
} as const;
type PaymentSearch = z.infer<typeof paymentSearchSchema>;
const route = getRouteApi("/_app/payments");

export function PaymentsTable() {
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
        (patch: SearchPatch<PaymentSearch>) =>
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

    const payments = useQuery({
        queryKey: listPaymentsQueryKey(),
        queryFn: () =>
            fetchAll((cursor) =>
                listPayments({ query: { limit: 200, cursor } })
            ),
    });
    const firm = useQuery({ queryKey: getFirmQueryKey(), queryFn: fetchFirm });
    const complete = useMutation({
        mutationFn: async (id: string) => {
            await completePayment({ path: { id }, headers: idempotent() });
        },
        onSuccess: async () => {
            toast.success("Payment completed");
            await Promise.all([
                qc.invalidateQueries({ predicate: byUrl("/payments") }),
                qc.invalidateQueries({ predicate: byUrl("/trading-accounts") }),
            ]);
        },
        onError: (error) => setError(errorMessage(error, "Complete failed")),
    });
    const refund = useMutation({
        mutationFn: async (id: string) =>
            refundPayment({ path: { id }, headers: idempotent() }),
        onSuccess: async (res) => {
            toast.success(
                res.requested
                    ? "Refund requested. The payment shows Refunded once the provider confirms."
                    : "Payment refunded"
            );
            await Promise.all([
                qc.invalidateQueries({ predicate: byUrl("/payments") }),
                qc.invalidateQueries({ predicate: byUrl("/trading-accounts") }),
            ]);
        },
        onError: (error) => setError(errorMessage(error, "Refund failed")),
    });

    const rows = useMemo(() => {
        const names = new Map(
            (firm.data?.products ?? []).map((p) => [p.id, p.name])
        );
        const needle = q.trim().toLowerCase();
        return (payments.data ?? [])
            .map((p) => ({ ...p, productName: names.get(p.productId) }))
            .filter((p) => {
                if (status && p.status !== status) {
                    return false;
                }
                if (
                    needle &&
                    !p.id.toLowerCase().includes(needle) &&
                    !p.userId.toLowerCase().includes(needle)
                ) {
                    return false;
                }
                return true;
            });
    }, [payments.data, firm.data, q, status]);

    const pageRows = rows.slice(
        pagination.pageIndex * pagination.pageSize,
        pagination.pageIndex * pagination.pageSize + pagination.pageSize
    );

    const onColumnFiltersChange = useCallback(
        (updater: Updater<ColumnFiltersState>) => {
            const next =
                typeof updater === "function"
                    ? updater(columnFilters)
                    : updater;
            const v = next.find((f) => f.id === "status")?.value;
            void setSearch({
                status: paymentStatuses.find((s) => s === v) ?? null,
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
                label: "Complete",
                icon: <CircleCheck />,
                testId: `payment-complete-${row.id}`,
                hidden: !can("payment", "complete"),
                disabled: row.status !== "pending" || complete.isPending,
                onSelect: async () => {
                    const ok = await confirm({
                        title: `Mark ${formatAmount(fromMinor(row.amount, row.currency))} ${row.currency} as paid?`,
                        description:
                            "Only do this once the cash has arrived. A trading account opens for the trader straight away.",
                        confirmLabel: "Mark paid",
                    });
                    if (!ok) {
                        return;
                    }
                    setError(null);
                    complete.mutate(row.id);
                },
            },
            {
                label: "Refund",
                icon: <Undo2 />,
                testId: `payment-refund-${row.id}`,
                variant: "destructive",
                hidden: !can("payment", "refund"),
                disabled: row.status !== "paid" || refund.isPending,
                onSelect: async () => {
                    const ok = await confirm({
                        title: `Refund ${formatAmount(fromMinor(row.amount, row.currency))} ${row.currency}?`,
                        description:
                            "The full amount goes back to the trader and their trading account fails. Only an account still in evaluation, with no payouts, can be refunded.",
                        confirmLabel: "Refund",
                        variant: "destructive",
                    });
                    if (!ok) {
                        return;
                    }
                    setError(null);
                    refund.mutate(row.id);
                },
            },
            {
                label: "Inspect account",
                icon: <SquareMousePointer />,
                testId: `payment-inspect-${row.id}`,
                hidden: !can("tradingAccount", "read"),
                disabled: !row.tradingAccountId,
                onSelect: () => {
                    if (!row.tradingAccountId) {
                        return;
                    }
                    void navigate({
                        to: "/trading-accounts/$id",
                        params: { id: row.tradingAccountId },
                    });
                },
            },
        ],
        [can, complete, confirm, navigate, refund, setError]
    );

    return (
        <DataTable
            columnFilters={columnFilters}
            columns={col.columns([
                col.accessor("id", { header: "ID", enableSorting: false }),
                col.accessor("userId", {
                    header: "User",
                    enableSorting: false,
                }),
                col.accessor("productId", {
                    header: "Product",
                    enableSorting: false,
                    cell: ({ row }) =>
                        row.original.productName ?? row.original.productId,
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
                            )}{" "}
                            <span className="text-muted-foreground">
                                {row.original.currency.toUpperCase()}
                            </span>
                        </span>
                    ),
                }),
                col.accessor("status", {
                    header: "Status",
                    enableSorting: false,
                    meta: {
                        filter: {
                            variant: "select",
                            options: paymentStatuses.map((s) => ({
                                label: formatEnum(s),
                                value: s,
                            })),
                        },
                    },
                    cell: ({ row }) => (
                        <StatusBadge
                            data-testid={`payment-status-${row.original.id}`}
                            status={row.original.status}
                        />
                    ),
                }),
                col.accessor("provider", {
                    header: "Provider",
                    enableSorting: false,
                    cell: ({ row }) => formatEnum(row.original.provider),
                }),
            ])}
            data={pageRows}
            empty="No payments."
            filter={q}
            loading={
                payments.isFetching || complete.isPending || refund.isPending
            }
            onColumnFiltersChange={onColumnFiltersChange}
            onFilterChange={onFilterChange}
            onPaginationChange={onPaginationChange}
            pagination={pagination}
            placeholder="Search by payment or user ID…"
            rowActions={rowActions}
            total={rows.length}
        />
    );
}
