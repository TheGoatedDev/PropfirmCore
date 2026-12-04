import { useConfirm } from "@propfirmcore/ui/components/confirm-dialog";
import {
    type ColumnFiltersState,
    createDataTableColumnHelper,
    DataTable,
    DataTableColumnHeader,
    type PaginationState,
    type SortingState,
} from "@propfirmcore/ui/components/data-table";
import { StatusBadge } from "@propfirmcore/ui/components/status-badge";
import { formatEnum } from "@propfirmcore/ui/lib/format";
import {
    keepPreviousData,
    useMutation,
    useQuery,
    useQueryClient,
} from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
    BadgeCheck,
    CircleCheck,
    CircleX,
    RotateCcw,
    SquareMousePointer,
} from "lucide-react";
import {
    parseAsIndex,
    parseAsInteger,
    parseAsString,
    parseAsStringLiteral,
    useQueryStates,
} from "nuqs";
import { useEffect, useState } from "react";
import { useCan } from "../access.ts";
import { api, failMsg, keys } from "../api.ts";
import { useUi } from "../stores/ui.ts";

type Account = {
    id: string;
    userId: string;
    status: string;
    brokerId: string;
    kycVerified?: boolean;
};

const col = createDataTableColumnHelper<Account>();
const sortIds = ["id", "status", "equity", "productId", "userId"] as const;
const accountStatuses = ["active", "passed", "failed"] as const;
const accountSearch = {
    q: parseAsString.withDefault(""),
    page: parseAsIndex.withDefault(0),
    pageSize: parseAsInteger.withDefault(10),
    sort: parseAsStringLiteral(sortIds),
    order: parseAsStringLiteral(["asc", "desc"]),
    status: parseAsStringLiteral(accountStatuses),
};

export const failConfirm = {
    title: "Fail this trading account?",
    description:
        "The trader can no longer trade it. An admin can reactivate it later.",
    confirmLabel: "Fail account",
    variant: "destructive",
} as const;

export const reactivateConfirm = {
    title: "Reactivate this trading account?",
    description:
        "It goes back to active on the same phase, balance and ruleset. Rules apply again on the next snapshot, so an account still below a floor fails again.",
    confirmLabel: "Reactivate",
} as const;

export function TradingAccountsTable() {
    const setError = useUi((s) => s.setError);
    const confirm = useConfirm();
    const can = useCan();
    const qc = useQueryClient();
    const navigate = useNavigate();
    const [{ q, page, pageSize, sort, order, status }, setSearch] =
        useQueryStates(accountSearch);
    const [filter, setFilter] = useState(q);
    const pagination: PaginationState = { pageIndex: page, pageSize };
    const sorting: SortingState = sort
        ? [{ id: sort, desc: order === "desc" }]
        : [];

    useEffect(() => {
        setFilter(q);
    }, [q]);

    useEffect(() => {
        const t = setTimeout(() => {
            const next = filter.trim();
            if (next === q) return;
            void setSearch({ q: next, page: 0 });
        }, 300);
        return () => clearTimeout(t);
    }, [filter, q, setSearch]);

    const columnFilters: ColumnFiltersState = status
        ? [{ id: "status", value: status }]
        : [];
    const accountQuery = {
        page: page + 1,
        pageSize,
        q: q || undefined,
        sort: sort
            ? order === "desc"
                ? (`-${sort}` as const)
                : sort
            : undefined,
        status: status ?? undefined,
    };

    const accounts = useQuery({
        queryKey: [...keys.accounts, accountQuery],
        queryFn: async () => {
            const { data, error } = await api.GET("/trading-accounts", {
                params: { query: accountQuery },
            });
            if (error) throw error;
            return data ?? { data: [], total: 0 };
        },
        placeholderData: keepPreviousData,
    });

    const setKyc = useMutation({
        mutationFn: async (input: { id: string; verified: boolean }) => {
            const { error } = await api.PUT("/users/{id}/kyc", {
                params: { path: { id: input.id } },
                body: { verified: input.verified },
            });
            if (error) throw error;
        },
        onSuccess: async () => {
            await qc.invalidateQueries({ queryKey: keys.accounts });
        },
        onError: (error) => setError(failMsg(error, "KYC failed")),
    });

    const force = useMutation({
        mutationFn: async (input: {
            id: string;
            action: "pass" | "fail" | "reactivate";
        }) => {
            const path =
                input.action === "pass"
                    ? "/trading-accounts/{id}/pass"
                    : input.action === "fail"
                      ? "/trading-accounts/{id}/fail"
                      : "/trading-accounts/{id}/reactivate";
            const { error } = await api.POST(path, {
                params: { path: { id: input.id } },
            });
            if (error) throw error;
        },
        onSuccess: async () => {
            await qc.invalidateQueries({ queryKey: keys.accounts });
        },
        onError: (error) => setError(failMsg(error, "Action failed")),
    });

    return (
        <DataTable
            columns={col.columns([
                col.accessor("id", {
                    header: ({ column }) => (
                        <DataTableColumnHeader column={column} title="ID" />
                    ),
                }),
                col.accessor("userId", {
                    header: ({ column }) => (
                        <DataTableColumnHeader column={column} title="User" />
                    ),
                }),
                col.accessor("brokerId", {
                    header: "Broker",
                    enableSorting: false,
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
            ])}
            data={accounts.data?.data ?? []}
            total={accounts.data?.total ?? 0}
            pagination={pagination}
            onPaginationChange={(updater) => {
                const next =
                    typeof updater === "function"
                        ? updater(pagination)
                        : updater;
                void setSearch({
                    page: next.pageIndex,
                    pageSize: next.pageSize,
                });
            }}
            sorting={sorting}
            onSortingChange={(updater) => {
                const next =
                    typeof updater === "function" ? updater(sorting) : updater;
                const col = next[0];
                const id = sortIds.find((s) => s === col?.id);
                void setSearch({
                    sort: id ?? null,
                    order: col ? (col.desc ? "desc" : "asc") : null,
                    page: 0,
                });
            }}
            filter={filter}
            onFilterChange={setFilter}
            columnFilters={columnFilters}
            onColumnFiltersChange={(updater) => {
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
            }}
            loading={accounts.isFetching}
            rowActions={(row) => [
                {
                    label: "Inspect",
                    icon: <SquareMousePointer />,
                    testId: `account-inspect-${row.id}`,
                    hidden: !can("tradingAccount", "read"),
                    onSelect: () =>
                        void navigate({
                            to: "/trading-accounts/$id",
                            params: { id: row.id },
                        }),
                },
                {
                    label: row.kycVerified ? "Unverify" : "Verify",
                    icon: <BadgeCheck />,
                    testId: `kyc-verify-${row.userId}`,
                    hidden: !can("kyc", "write"),
                    onSelect: () => {
                        setError(null);
                        setKyc.mutate({
                            id: row.userId,
                            verified: !row.kycVerified,
                        });
                    },
                },
                {
                    label: "Pass",
                    icon: <CircleCheck />,
                    testId: `account-pass-${row.id}`,
                    hidden: !can("tradingAccount", "pass"),
                    disabled: row.status !== "active",
                    onSelect: () => {
                        setError(null);
                        force.mutate({ id: row.id, action: "pass" });
                    },
                },
                // A failed account offers Reactivate where Fail would be.
                row.status === "failed"
                    ? {
                          label: "Reactivate",
                          icon: <RotateCcw />,
                          testId: `account-reactivate-${row.id}`,
                          hidden: !can("tradingAccount", "reactivate"),
                          onSelect: async () => {
                              const ok = await confirm(reactivateConfirm);
                              if (!ok) return;
                              setError(null);
                              force.mutate({
                                  id: row.id,
                                  action: "reactivate",
                              });
                          },
                      }
                    : {
                          label: "Fail",
                          icon: <CircleX />,
                          variant: "destructive",
                          testId: `account-fail-${row.id}`,
                          hidden: !can("tradingAccount", "fail"),
                          disabled: row.status !== "active",
                          onSelect: async () => {
                              const ok = await confirm(failConfirm);
                              if (!ok) return;
                              setError(null);
                              force.mutate({ id: row.id, action: "fail" });
                          },
                      },
            ]}
        />
    );
}
