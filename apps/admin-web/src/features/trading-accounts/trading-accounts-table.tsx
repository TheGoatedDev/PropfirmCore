import {
    byUrl,
    errorMessage,
    failTradingAccount,
    listTradingAccounts,
    listTradingAccountsQueryKey,
    passTradingAccount,
    reactivateTradingAccount,
    replaceUserKyc,
} from "@propfirmcore/api-client";
import { useConfirm } from "@propfirmcore/ui/components/confirm-dialog";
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
import { toast } from "@propfirmcore/ui/components/sonner";
import { StatusBadge } from "@propfirmcore/ui/components/status-badge";
import { formatEnum } from "@propfirmcore/ui/lib/format";
import type { SearchPatch } from "@propfirmcore/ui/lib/table-search";
import {
    applySearch,
    tableSearchDefaults,
    tableSearchSchema,
} from "@propfirmcore/ui/lib/table-search";
import {
    keepPreviousData,
    useMutation,
    useQuery,
    useQueryClient,
} from "@tanstack/react-query";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import {
    BadgeCheck,
    CircleCheck,
    CircleX,
    RotateCcw,
    SquareMousePointer,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { z } from "zod";
import { useCan } from "@/hooks/use-access.ts";
import { useUi } from "@/hooks/use-ui.ts";

interface Account {
    brokerId: string;
    id: string;
    kycVerified?: boolean;
    status: string;
    userId: string;
}

const col = createDataTableColumnHelper<Account>();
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
const route = getRouteApi("/_app/trading-accounts/");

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
            if (next === q) {
                return;
            }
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
        queryKey: listTradingAccountsQueryKey({ query: accountQuery }),
        queryFn: () => listTradingAccounts({ query: accountQuery }),
        placeholderData: keepPreviousData,
    });

    const setKyc = useMutation({
        mutationFn: async (input: { id: string; verified: boolean }) => {
            await replaceUserKyc({
                path: { id: input.id },
                body: { kycVerified: input.verified },
            });
        },
        onSuccess: async (_, { verified }) => {
            toast.success(verified ? "KYC verified" : "KYC unverified");
            await qc.invalidateQueries({
                predicate: byUrl("/trading-accounts"),
            });
        },
        onError: (error) => setError(errorMessage(error, "KYC failed")),
    });

    const force = useMutation({
        mutationFn: async (input: {
            id: string;
            action: "pass" | "fail" | "reactivate";
        }) => {
            const call =
                input.action === "pass"
                    ? passTradingAccount
                    : input.action === "fail"
                      ? failTradingAccount
                      : reactivateTradingAccount;
            await call({ path: { id: input.id } });
        },
        onSuccess: async (_, { action }) => {
            toast.success(
                action === "pass"
                    ? "Account passed"
                    : action === "fail"
                      ? "Account failed"
                      : "Account reactivated"
            );
            await qc.invalidateQueries({
                predicate: byUrl("/trading-accounts"),
            });
        },
        onError: (error) => setError(errorMessage(error, "Action failed")),
    });

    return (
        <DataTable
            columnFilters={columnFilters}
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
            filter={filter}
            loading={accounts.isFetching}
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
            onFilterChange={setFilter}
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
            pagination={pagination}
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
                              if (!ok) {
                                  return;
                              }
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
                              if (!ok) {
                                  return;
                              }
                              setError(null);
                              force.mutate({ id: row.id, action: "fail" });
                          },
                      },
            ]}
            sorting={sorting}
            total={accounts.data?.total ?? 0}
        />
    );
}
