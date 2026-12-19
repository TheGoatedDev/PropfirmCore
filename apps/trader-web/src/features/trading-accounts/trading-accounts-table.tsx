import {
    fetchAll,
    listProductsQueryOptions,
    listUserTradingAccounts,
    listUserTradingAccountsQueryKey,
} from "@propfirmcore/api-client";
import type { TradingAccountWire } from "@propfirmcore/contracts/trading-accounts";
import { tradingAccountFromWire } from "@propfirmcore/contracts/trading-accounts";
import type {
    ColumnFiltersState,
    PaginationState,
    SortingState,
} from "@propfirmcore/ui/components/data-table";
import {
    createDataTableColumnHelper,
    DataTable,
    DataTableColumnHeader,
} from "@propfirmcore/ui/components/data-table";
import { StatusBadge } from "@propfirmcore/ui/components/status-badge";
import { formatAmount, formatEnum } from "@propfirmcore/ui/lib/format";
import type { SearchPatch } from "@propfirmcore/ui/lib/table-search";
import {
    applySearch,
    tableSearchDefaults,
    tableSearchSchema,
} from "@propfirmcore/ui/lib/table-search";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { SquareMousePointer } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { z } from "zod";

const sortIds = ["id", "status", "equity", "productId", "userId"] as const;
const accountStatuses = ["active", "passed", "failed"] as const;
export const accountSearchSchema = tableSearchSchema.extend({
    sort: z.enum(sortIds).optional().catch(undefined),
    order: z.enum(["asc", "desc"]).optional().catch(undefined),
    status: z.enum(accountStatuses).optional().catch(undefined),
});
export const accountSearchDefaults = {
    ...tableSearchDefaults,
} as const;
type AccountSearch = z.infer<typeof accountSearchSchema>;
const route = getRouteApi("/_app/");

interface Account {
    equity: number;
    id: string;
    productId: string;
    productName?: string;
    status: string;
}

const col = createDataTableColumnHelper<Account>();
const columns = col.columns([
    col.accessor("id", {
        header: ({ column }) => (
            <DataTableColumnHeader column={column} title="ID" />
        ),
    }),
    col.accessor("productId", {
        header: ({ column }) => (
            <DataTableColumnHeader column={column} title="Product" />
        ),
        cell: ({ row }) => row.original.productName ?? row.original.productId,
    }),
    col.accessor("status", {
        header: ({ column }) => (
            <DataTableColumnHeader column={column} title="Status" />
        ),
        meta: {
            filter: {
                variant: "select",
                options: accountStatuses.map((s) => ({
                    label: formatEnum(s),
                    value: s,
                })),
            },
        },
        cell: ({ row }) => (
            <StatusBadge
                data-testid="account-status"
                status={row.original.status}
            />
        ),
    }),
    col.accessor("equity", {
        header: ({ column }) => (
            <DataTableColumnHeader column={column} title="Equity" />
        ),
        cell: ({ row }) => formatAmount(row.original.equity),
    }),
]);

/** The table's q, status and sort, applied to every row the trader has. */
export function tableRows<
    T extends { id: string; status: string; [k: string]: unknown },
>(
    rows: T[],
    s: { q: string; status?: string; sort?: string; order?: "asc" | "desc" }
): T[] {
    const q = s.q.trim().toLowerCase();
    const kept = rows.filter(
        (r) =>
            (!s.status || r.status === s.status) &&
            (!q ||
                r.id.toLowerCase().includes(q) ||
                r.status.toLowerCase().includes(q))
    );
    const key = s.sort ?? "id";
    const dir = s.order === "desc" ? -1 : 1;
    return [...kept].sort((a, b) => {
        const x = a[key];
        const y = b[key];
        if (x === y) {
            return a.id < b.id ? -1 : 1;
        }
        return (x ?? "") < (y ?? "") ? -dir : dir;
    });
}

function sortOrder(c?: { desc: boolean }) {
    if (!c) {
        return null;
    }
    return c.desc ? "desc" : "asc";
}

export function TradingAccountsTable() {
    const _navigate = useNavigate();
    const search = route.useSearch();
    const { q, pageSize, sort, order, status } = search;
    const page = search.page - 1;
    const navigate = route.useNavigate();
    const setSearch = useCallback(
        (patch: SearchPatch<AccountSearch>) =>
            navigate({
                search: (prev) => applySearch(prev, patch),
                replace: true,
            }),
        [navigate]
    );
    const [filter, setFilter] = useState(q);
    const pagination: PaginationState = useMemo(
        () => ({ pageIndex: page, pageSize }),
        [page, pageSize]
    );
    const sorting: SortingState = useMemo(
        () => (sort ? [{ id: sort, desc: order === "desc" }] : []),
        [sort, order]
    );

    useEffect(() => {
        setFilter(q);
    }, [q]);

    useEffect(() => {
        const t = setTimeout(() => {
            const next = filter.trim();
            if (next === q) {
                return;
            }
            void setSearch({ q: next, page: 0 });
        }, 300);
        return () => clearTimeout(t);
    }, [filter, q, setSearch]);

    const columnFilters: ColumnFiltersState = useMemo(
        () => (status ? [{ id: "status", value: status }] : []),
        [status]
    );
    const onColumnFiltersChange = useCallback(
        (
            updater:
                | ColumnFiltersState
                | ((old: ColumnFiltersState) => ColumnFiltersState)
        ) => {
            const next =
                typeof updater === "function"
                    ? updater(columnFilters)
                    : updater;
            const v = next.find((f) => f.id === "status")?.value;
            const nextStatus = accountStatuses.find((s) => s === v);
            void setSearch({
                status: nextStatus ?? null,
                page: 0,
            });
        },
        [columnFilters, setSearch]
    );
    const onPaginationChange = useCallback(
        (
            updater:
                | PaginationState
                | ((old: PaginationState) => PaginationState)
        ) => {
            const next =
                typeof updater === "function" ? updater(pagination) : updater;
            void setSearch({
                page: next.pageIndex,
                pageSize: next.pageSize,
            });
        },
        [pagination, setSearch]
    );
    const onSortingChange = useCallback(
        (updater: SortingState | ((old: SortingState) => SortingState)) => {
            const next =
                typeof updater === "function" ? updater(sorting) : updater;
            const [nextCol] = next;
            const id = sortIds.find((s) => s === nextCol?.id);
            void setSearch({
                sort: id ?? null,
                order: sortOrder(nextCol),
                page: 0,
            });
        },
        [sorting, setSearch]
    );
    const { me } = route.useRouteContext();
    // A trader has few accounts: follow the cursor list, then filter, sort
    // and page here. Only the admin table pages on the server.
    const accounts = useQuery({
        queryKey: listUserTradingAccountsQueryKey({ path: { id: me.id } }),
        queryFn: async () => {
            const all = await fetchAll((cursor) =>
                listUserTradingAccounts({
                    path: { id: me.id },
                    query: { cursor },
                })
            );
            // The server fills schema defaults the generated type leaves optional.
            return (all as TradingAccountWire[]).map(tradingAccountFromWire);
        },
        placeholderData: keepPreviousData,
    });
    const visible = tableRows(accounts.data ?? [], { q, status, sort, order });
    const products = useQuery({
        ...listProductsQueryOptions(),
        select: (data) => data.data,
    });
    const names = new Map((products.data ?? []).map((p) => [p.id, p.name]));
    const rows = visible
        .slice(page * pageSize, (page + 1) * pageSize)
        .map((a) => ({ ...a, productName: names.get(a.productId) }));

    const rowActions = useCallback(
        (row: Account) => [
            {
                label: "Inspect",
                icon: <SquareMousePointer />,
                testId: `trading-account-inspect-${row.id}`,
                onSelect: () =>
                    void navigate({
                        to: "/trading-accounts/$id",
                        params: { id: row.id },
                    }),
            },
        ],
        [navigate]
    );

    return (
        <DataTable
            columnFilters={columnFilters}
            columns={columns}
            data={rows}
            filter={filter}
            loading={accounts.isFetching}
            onColumnFiltersChange={onColumnFiltersChange}
            onFilterChange={setFilter}
            onPaginationChange={onPaginationChange}
            onSortingChange={onSortingChange}
            pagination={pagination}
            rowActions={rowActions}
            sorting={sorting}
            total={visible.length}
        />
    );
}
