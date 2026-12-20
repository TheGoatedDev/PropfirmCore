import { errorMessage, getFirmQueryKey } from "@propfirmcore/api-client";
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
    brand: string;
    id: string;
    name: string;
    phases: number;
}

const col = createDataTableColumnHelper<Row>();
const textFilter = { filter: { variant: "text" as const } };
export const productSearchSchema = tableSearchSchema.extend({
    id: z.string().default("").catch(""),
    name: z.string().default("").catch(""),
});
export const productSearchDefaults = {
    ...tableSearchDefaults,
    id: "",
    name: "",
} as const;
type ProductSearch = z.infer<typeof productSearchSchema>;
const route = getRouteApi("/_app/products/");

export function ProductsTable({ actions }: { actions?: ReactNode }) {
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
        (patch: SearchPatch<ProductSearch>) =>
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
        mutationFn: (productId: string) =>
            saveFirmSlice((current) => ({
                ...current,
                products: current.products.filter((p) => p.id !== productId),
            })),
        onSuccess: (data) => {
            setError(null);
            qc.setQueryData(getFirmQueryKey(), data);
            toast.success("Product deleted");
        },
        onError: (err) => setError(errorMessage(err, "Delete failed")),
    });

    const rows = useMemo(() => {
        const needle = q.trim().toLowerCase();
        const idNeedle = id.trim().toLowerCase();
        const nameNeedle = name.trim().toLowerCase();
        return (firm.data?.products ?? [])
            .map((p) => ({
                id: p.id,
                name: p.name,
                brand:
                    firm.data?.brands.find((b) => b.id === p.brandId)?.name ??
                    p.brandId,
                phases: p.phases.length,
            }))
            .filter((p) => {
                if (
                    needle &&
                    !p.id.toLowerCase().includes(needle) &&
                    !p.name.toLowerCase().includes(needle) &&
                    !p.brand.toLowerCase().includes(needle)
                ) {
                    return false;
                }
                if (idNeedle && !p.id.toLowerCase().includes(idNeedle)) {
                    return false;
                }
                if (nameNeedle && !p.name.toLowerCase().includes(nameNeedle)) {
                    return false;
                }
                return true;
            });
    }, [q, id, name, firm.data]);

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
                testId: `product-inspect-${row.id}`,
                onSelect: () =>
                    void navigate({
                        to: "/products/$id",
                        params: { id: row.id },
                    }),
            },
            {
                label: "Delete",
                icon: <Trash2 />,
                variant: "destructive",
                testId: `product-delete-${row.id}`,
                onSelect: async () => {
                    const ok = await confirm({
                        title: `Delete ${row.name}?`,
                        description:
                            "This removes the product from the firm config. Existing trading accounts keep their history.",
                        confirmLabel: "Delete product",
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
                    col.accessor("brand", {
                        header: "Brand",
                        enableSorting: false,
                    }),
                    col.accessor("phases", {
                        header: "Phases",
                        enableSorting: false,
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
