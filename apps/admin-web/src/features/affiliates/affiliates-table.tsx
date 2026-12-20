import {
    byUrl,
    createCommissionPayout,
    disableAffiliate,
    enableAffiliate,
    errorMessage,
    fetchAll,
    listAffiliates,
    listAffiliatesQueryKey,
} from "@propfirmcore/api-client";
import type { AffiliateAdmin } from "@propfirmcore/contracts/affiliates";
import { useConfirm } from "@propfirmcore/ui/components/confirm-dialog";
import type {
    DataTableRowAction,
    PaginationState,
} from "@propfirmcore/ui/components/data-table";
import {
    createDataTableColumnHelper,
    DataTable,
} from "@propfirmcore/ui/components/data-table";
import { toast } from "@propfirmcore/ui/components/sonner";
import { StatusBadge } from "@propfirmcore/ui/components/status-badge";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Ban, Banknote, CircleCheck, SquareMousePointer } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { money } from "@/features/affiliates/affiliate-money.ts";
import { useCan } from "@/hooks/use-access.ts";
import { useUi } from "@/hooks/use-ui.ts";
import { idempotent } from "@/lib/api.ts";

const col = createDataTableColumnHelper<AffiliateAdmin>();

const right = (label: string) => () => (
    <span className="block text-right">{label}</span>
);

/** Shared by the list and the detail page. */
export function useAffiliateActions() {
    const setError = useUi((s) => s.setError);
    const confirm = useConfirm();
    const qc = useQueryClient();
    const act = useMutation({
        mutationFn: async (input: {
            id: string;
            action: "pay" | "disable" | "enable";
        }) => {
            const path = { id: input.id };
            if (input.action === "pay") {
                await createCommissionPayout({ path, headers: idempotent() });
            } else if (input.action === "disable") {
                await disableAffiliate({ path });
            } else {
                await enableAffiliate({ path });
            }
        },
        onSuccess: async (_, { action }) => {
            toast.success(
                {
                    pay: "Marked paid",
                    disable: "Affiliate disabled",
                    enable: "Affiliate enabled",
                }[action]
            );
            await qc.invalidateQueries({ predicate: byUrl("/affiliates") });
        },
        onError: (error) => setError(errorMessage(error, "Action failed")),
    });
    const pay = useCallback(
        async (a: AffiliateAdmin) => {
            const ok = await confirm({
                title: `Mark ${money(a.earnings.payable, a.earnings.currency)} paid to ${a.email}?`,
                description:
                    "Send the cash first. This records it; nothing is sent from here.",
                confirmLabel: "Mark paid",
            });
            if (ok) {
                setError(null);
                act.mutate({ id: a.userId, action: "pay" });
            }
        },
        [act, confirm, setError]
    );
    const toggle = useCallback(
        async (a: AffiliateAdmin) => {
            if (a.disabled) {
                act.mutate({ id: a.userId, action: "enable" });
                return;
            }
            const ok = await confirm({
                title: `Disable ${a.email} as an Affiliate?`,
                description:
                    "Their code stops referring sign-ups and no new Commission accrues. Their ledger stays.",
                confirmLabel: "Disable",
                variant: "destructive",
            });
            if (ok) {
                act.mutate({ id: a.userId, action: "disable" });
            }
        },
        [act, confirm]
    );
    return { pay, toggle, pending: act.isPending };
}

export function AffiliatesTable() {
    const can = useCan();
    const navigate = useNavigate();
    const [filter, setFilter] = useState("");
    const [pagination, setPagination] = useState<PaginationState>({
        pageIndex: 0,
        pageSize: 20,
    });
    const list = useQuery({
        queryKey: listAffiliatesQueryKey(),
        queryFn: () =>
            fetchAll((cursor) =>
                listAffiliates({
                    query: { limit: 200, cursor, sort: "-createdAt" },
                })
            ),
    });
    const { pay, toggle, pending } = useAffiliateActions();

    const rows = useMemo(() => {
        const needle = filter.trim().toLowerCase();
        return (list.data ?? []).filter(
            (a) =>
                !needle ||
                a.email.toLowerCase().includes(needle) ||
                a.code.toLowerCase().includes(needle)
        );
    }, [list.data, filter]);
    const start = pagination.pageIndex * pagination.pageSize;
    const onFilterChange = useCallback((v: string) => {
        setFilter(v);
        setPagination((p) => ({ ...p, pageIndex: 0 }));
    }, []);

    const rowActions = useCallback(
        (a: AffiliateAdmin): DataTableRowAction[] => [
            {
                label: "Open",
                icon: <SquareMousePointer />,
                testId: `affiliate-open-${a.code}`,
                onSelect: () =>
                    void navigate({
                        to: "/affiliates/$id",
                        params: { id: a.userId },
                    }),
            },
            {
                label: "Mark paid",
                icon: <Banknote />,
                testId: `affiliate-pay-${a.code}`,
                hidden: !can("affiliate", "pay"),
                disabled: a.earnings.payable <= 0,
                onSelect: () => void pay(a),
            },
            {
                label: a.disabled ? "Enable" : "Disable",
                icon: a.disabled ? <CircleCheck /> : <Ban />,
                variant: a.disabled ? undefined : "destructive",
                testId: `affiliate-toggle-${a.code}`,
                hidden: !can("affiliate", "disable"),
                onSelect: () => void toggle(a),
            },
        ],
        [can, navigate, pay, toggle]
    );

    return (
        <DataTable
            columns={col.columns([
                col.accessor("email", { header: "User", enableSorting: false }),
                col.accessor("code", {
                    header: "Code",
                    enableSorting: false,
                    cell: ({ row }) => <code>{row.original.code}</code>,
                }),
                col.accessor("referrals", {
                    header: right("Referrals"),
                    enableSorting: false,
                    cell: ({ row }) => (
                        <span className="block text-right tabular-nums">
                            {row.original.referrals}
                        </span>
                    ),
                }),
                col.accessor((a) => a.earnings.payable, {
                    id: "payable",
                    header: right("Payable"),
                    enableSorting: false,
                    cell: ({ row }) => (
                        <span className="block text-right tabular-nums">
                            {money(
                                row.original.earnings.payable,
                                row.original.earnings.currency
                            )}
                        </span>
                    ),
                }),
                col.accessor((a) => a.earnings.paid, {
                    id: "paid",
                    header: right("Paid"),
                    enableSorting: false,
                    cell: ({ row }) => (
                        <span className="block text-right tabular-nums">
                            {money(
                                row.original.earnings.paid,
                                row.original.earnings.currency
                            )}
                        </span>
                    ),
                }),
                col.accessor("disabled", {
                    header: "Status",
                    enableSorting: false,
                    cell: ({ row }) =>
                        row.original.disabled ? (
                            <StatusBadge status="disabled" />
                        ) : (
                            <StatusBadge status="active" />
                        ),
                }),
            ])}
            data={rows.slice(start, start + pagination.pageSize)}
            empty="No Affiliates yet. Traders opt in from their Affiliate page."
            filter={filter}
            loading={list.isFetching || pending}
            onFilterChange={onFilterChange}
            onPaginationChange={setPagination}
            pagination={pagination}
            placeholder="Search by email or code…"
            rowActions={rowActions}
            total={rows.length}
        />
    );
}
