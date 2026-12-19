import { errorMessage, getFirmQueryKey } from "@propfirmcore/api-client";
import {
    Alert,
    AlertDescription,
    AlertTitle,
} from "@propfirmcore/ui/components/alert";
import { Badge } from "@propfirmcore/ui/components/badge";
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
import type { SearchPatch } from "@propfirmcore/ui/lib/table-search";
import {
    applySearch,
    tableSearchDefaults,
    tableSearchSchema,
} from "@propfirmcore/ui/lib/table-search";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { SquareMousePointer, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { useCallback, useMemo } from "react";
import { z } from "zod";
import { fetchFirm, saveFirmSlice } from "@/features/firm/firm-api.ts";
import { useUi } from "@/hooks/use-ui.ts";

type Updater<T> = T | ((old: T) => T);

interface Row {
    bridgeDisabled: boolean;
    id: string;
    ingestKey: "Set" | "Missing";
    name: string;
    provider: string;
}

const col = createDataTableColumnHelper<Row>();
const textFilter = { filter: { variant: "text" as const } };
export const brokerSearchSchema = tableSearchSchema.extend({
    id: z.string().default("").catch(""),
    name: z.string().default("").catch(""),
});
export const brokerSearchDefaults = {
    ...tableSearchDefaults,
    id: "",
    name: "",
} as const;
type BrokerSearch = z.infer<typeof brokerSearchSchema>;
const route = getRouteApi("/_app/brokers/");

export function BrokersTable({ actions }: { actions?: ReactNode }) {
    const setError = useUi((s) => s.setError);
    const confirm = useConfirm();
    const qc = useQueryClient();
    const _navigate = useNavigate();
    const firm = useQuery({ queryKey: getFirmQueryKey(), queryFn: fetchFirm });
    const search = route.useSearch();
    const { q, id, name, pageSize } = search;
    const page = search.page - 1;
    const navigate = route.useNavigate();
    const setSearch = useCallback(
        (patch: SearchPatch<BrokerSearch>) =>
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
    const columnFilters: ColumnFiltersState = useMemo(
        () => [
            ...(id ? [{ id: "id", value: id }] : []),
            ...(name ? [{ id: "name", value: name }] : []),
        ],
        [id, name]
    );
    const remove = useMutation({
        mutationFn: (brokerId: string) =>
            saveFirmSlice((current) => ({
                ...current,
                brokers: current.brokers.filter((b) => b.id !== brokerId),
            })),
        onSuccess: (data) => {
            setError(null);
            qc.setQueryData(getFirmQueryKey(), data);
            toast.success("Broker deleted");
        },
        onError: (err) => setError(errorMessage(err, "Delete failed")),
    });

    const rows = useMemo(() => {
        const needle = q.trim().toLowerCase();
        const idNeedle = id.trim().toLowerCase();
        const nameNeedle = name.trim().toLowerCase();
        return (firm.data?.brokers ?? [])
            .map((b) => ({
                id: b.id,
                name: b.name,
                provider: b.bridge.provider,
                bridgeDisabled: Boolean(b.bridgeDisabledAt),
                ingestKey: b.hasIngestKey
                    ? ("Set" as const)
                    : ("Missing" as const),
            }))
            .filter((b) => {
                if (
                    needle &&
                    !b.id.toLowerCase().includes(needle) &&
                    !b.name.toLowerCase().includes(needle)
                ) {
                    return false;
                }
                if (idNeedle && !b.id.toLowerCase().includes(idNeedle)) {
                    return false;
                }
                if (nameNeedle && !b.name.toLowerCase().includes(nameNeedle)) {
                    return false;
                }
                return true;
            });
    }, [q, id, name, firm.data]);

    const disabled = (firm.data?.brokers ?? []).filter(
        (b) => b.bridgeDisabledAt
    );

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
            const nextId = next.find((f) => f.id === "id")?.value;
            const nextName = next.find((f) => f.id === "name")?.value;
            void setSearch({
                id: typeof nextId === "string" ? nextId : "",
                name: typeof nextName === "string" ? nextName : "",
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
                label: "Inspect",
                icon: <SquareMousePointer />,
                testId: `broker-inspect-${row.id}`,
                onSelect: () =>
                    void navigate({
                        to: "/brokers/$id",
                        params: { id: row.id },
                    }),
            },
            {
                label: "Delete",
                icon: <Trash2 />,
                variant: "destructive",
                testId: `broker-delete-${row.id}`,
                onSelect: async () => {
                    const ok = await confirm({
                        title: `Delete ${row.name}?`,
                        description:
                            "This removes the broker from the firm config. Existing trading accounts keep their history.",
                        confirmLabel: "Delete broker",
                        variant: "destructive",
                    });
                    if (!ok) {
                        return;
                    }
                    setError(null);
                    remove.mutate(row.id);
                },
            },
        ],
        [confirm, navigate, remove, setError]
    );

    return (
        <>
            {firm.isError ? (
                <p>{errorMessage(firm.error, "Could not load firm")}</p>
            ) : null}
            {disabled.length ? (
                <Alert
                    data-testid="brokers-bridge-disabled"
                    variant="destructive"
                >
                    <AlertTitle>
                        {disabled.length === 1
                            ? "A bridge is disabled"
                            : `${disabled.length} bridges are disabled`}
                    </AlertTitle>
                    <AlertDescription>
                        {disabled.map((b) => b.name).join(", ")}: deliveries
                        failed too many times in a row. Bridge calls fail until
                        you re-enable it on the broker page.
                    </AlertDescription>
                </Alert>
            ) : null}
            <DataTable
                actions={actions}
                columnFilters={columnFilters}
                columns={col.columns([
                    col.accessor("id", {
                        header: "ID",
                        enableSorting: false,
                        meta: textFilter,
                    }),
                    col.accessor("name", {
                        header: "Name",
                        enableSorting: false,
                        meta: textFilter,
                    }),
                    col.accessor("provider", {
                        header: "Bridge",
                        enableSorting: false,
                        cell: (c) => (
                            <span className="flex items-center gap-2">
                                {c.getValue()}
                                {c.row.original.bridgeDisabled ? (
                                    <Badge
                                        data-testid={`broker-bridge-disabled-${c.row.original.id}`}
                                        variant="destructive"
                                    >
                                        Disabled
                                    </Badge>
                                ) : null}
                            </span>
                        ),
                    }),
                    col.accessor("ingestKey", {
                        header: "Ingest key",
                        enableSorting: false,
                        cell: (c) => (
                            <Badge
                                data-testid={`broker-ingest-status-${c.row.original.id}`}
                                variant={
                                    c.getValue() === "Set"
                                        ? "success"
                                        : "destructive"
                                }
                            >
                                {c.getValue()}
                            </Badge>
                        ),
                    }),
                ])}
                data={pageRows}
                filter={q}
                loading={firm.isFetching}
                onColumnFiltersChange={onColumnFiltersChange}
                onFilterChange={onFilterChange}
                onPaginationChange={onPaginationChange}
                pagination={pagination}
                rowActions={rowActions}
                total={rows.length}
            />
        </>
    );
}
