import { ContextMenu } from "@base-ui/react/context-menu";
import { Popover } from "@base-ui/react/popover";
import { Button } from "@propfirmcore/ui/components/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@propfirmcore/ui/components/dropdown-menu";
import { Input } from "@propfirmcore/ui/components/input";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@propfirmcore/ui/components/table";
import {
    Tooltip,
    TooltipContent,
    TooltipProvider,
    TooltipTrigger,
} from "@propfirmcore/ui/components/tooltip";
import type { DataTableFeatures } from "@propfirmcore/ui/lib/data-table-features";
import { features } from "@propfirmcore/ui/lib/data-table-features";
import type {
    Column,
    ColumnDef,
    ColumnFiltersState,
    PaginationState,
    RowData,
    SortingState,
} from "@tanstack/react-table";
import { createColumnHelper, useTable } from "@tanstack/react-table";
import {
    ArrowDown,
    ArrowUp,
    ArrowUpDown,
    Ellipsis,
    Filter,
    Search,
} from "lucide-react";
import type { ReactNode } from "react";

export type { ColumnFiltersState, PaginationState, SortingState };
export { type DataTableFeatures, features };

export type DataTableFilterMeta =
    | { variant: "text" }
    | { variant: "select"; options: { label: string; value: string }[] };

interface ColumnMeta {
    filter?: DataTableFilterMeta;
}

function filterMeta(column: {
    columnDef: { meta?: unknown };
}): DataTableFilterMeta | undefined {
    return (column.columnDef.meta as ColumnMeta | undefined)?.filter;
}

export function createDataTableColumnHelper<TData extends RowData>() {
    return createColumnHelper<DataTableFeatures, TData>();
}

export function DataTableColumnHeader<TData extends RowData, TValue>({
    column,
    title,
}: {
    column: Column<DataTableFeatures, TData, TValue>;
    title: string;
}) {
    if (!column.getCanSort()) {
        return title;
    }
    const sorted = column.getIsSorted();
    const Icon =
        sorted === "asc"
            ? ArrowUp
            : sorted === "desc"
              ? ArrowDown
              : ArrowUpDown;
    return (
        <Button
            aria-label={`${title}, ${
                sorted === "asc"
                    ? "sorted ascending"
                    : sorted === "desc"
                      ? "sorted descending"
                      : "sortable"
            }`}
            onClick={() => column.toggleSorting()}
            variant="ghost"
        >
            {title}
            <Icon />
        </Button>
    );
}

function ColumnFilterControl<TData extends RowData>({
    column,
}: {
    column: Column<DataTableFeatures, TData, unknown>;
}) {
    const meta = filterMeta(column);
    if (!meta) {
        return null;
    }
    const value = String(column.getFilterValue() ?? "");
    if (meta.variant === "select") {
        return (
            <select
                aria-label={`Filter ${column.id}`}
                className="border-input h-8 w-full rounded-lg border bg-transparent px-2 text-sm"
                data-testid={`table-filter-${column.id}`}
                onChange={(event) =>
                    column.setFilterValue(event.target.value || undefined)
                }
                value={value}
            >
                <option value="">All</option>
                {meta.options.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                        {opt.label}
                    </option>
                ))}
            </select>
        );
    }
    return (
        <Input
            aria-label={`Filter ${column.id}`}
            data-testid={`table-filter-${column.id}`}
            onChange={(event) =>
                column.setFilterValue(event.target.value || undefined)
            }
            value={value}
        />
    );
}

function ColumnFilter<TData extends RowData>({
    column,
}: {
    column: Column<DataTableFeatures, TData, unknown>;
}) {
    if (!filterMeta(column)) {
        return null;
    }
    const active = String(column.getFilterValue() ?? "") !== "";
    return (
        <Popover.Root>
            <Popover.Trigger
                render={
                    <Button
                        aria-label={`Filter ${column.id}`}
                        aria-pressed={active}
                        className={active ? undefined : "text-muted-foreground"}
                        data-testid={`table-filter-toggle-${column.id}`}
                        size="icon-xs"
                        variant="ghost"
                    />
                }
            >
                <Filter className={active ? "fill-current" : undefined} />
            </Popover.Trigger>
            <Popover.Portal>
                <Popover.Positioner
                    align="start"
                    className="isolate z-50"
                    side="bottom"
                    sideOffset={4}
                >
                    <Popover.Popup className="bg-popover ring-foreground/10 w-48 rounded-lg p-2 shadow-md ring-1">
                        <ColumnFilterControl column={column} />
                    </Popover.Popup>
                </Popover.Positioner>
            </Popover.Portal>
        </Popover.Root>
    );
}

export interface DataTableRowAction {
    disabled?: boolean;
    /** Leave the action out, e.g. when the user lacks the Permission. */
    hidden?: boolean;
    icon?: ReactNode;
    label: string;
    onSelect: () => void;
    testId?: string;
    variant?: "default" | "destructive";
}

// Inline up to this many row actions; the rest go in the overflow menu.
const INLINE_ROW_ACTIONS = 5;

function RowActionsMenu({
    items,
    testId,
}: {
    items: DataTableRowAction[];
    testId: string;
}) {
    if (!items.length) {
        return null;
    }
    const inline = items.slice(0, INLINE_ROW_ACTIONS);
    const overflow = items.slice(INLINE_ROW_ACTIONS);
    return (
        <div className="flex items-center gap-0.5">
            {inline.map((item) => (
                <Tooltip key={item.label}>
                    <TooltipTrigger
                        render={
                            <Button
                                aria-label={item.label}
                                className={
                                    item.variant === "destructive"
                                        ? "text-destructive hover:bg-destructive-subtle hover:text-destructive"
                                        : undefined
                                }
                                data-testid={item.testId}
                                disabled={item.disabled}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    item.onSelect();
                                }}
                                size="icon-sm"
                                variant="ghost"
                            />
                        }
                    >
                        {item.icon ?? <span>{item.label.charAt(0)}</span>}
                    </TooltipTrigger>
                    <TooltipContent>{item.label}</TooltipContent>
                </Tooltip>
            ))}
            {overflow.length ? (
                <DropdownMenu>
                    <DropdownMenuTrigger
                        render={
                            <Button
                                aria-label="More actions"
                                data-testid={testId}
                                onClick={(event) => event.stopPropagation()}
                                size="icon-sm"
                                variant="ghost"
                            />
                        }
                    >
                        <Ellipsis />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                        align="start"
                        onClick={(event) => event.stopPropagation()}
                    >
                        {overflow.map((item) => (
                            <DropdownMenuItem
                                data-testid={item.testId}
                                disabled={item.disabled}
                                key={item.label}
                                onClick={() => item.onSelect()}
                                variant={item.variant ?? "default"}
                            >
                                {item.icon}
                                {item.label}
                            </DropdownMenuItem>
                        ))}
                    </DropdownMenuContent>
                </DropdownMenu>
            ) : null}
        </div>
    );
}

export function DataTable<TData extends RowData>({
    columns,
    data,
    total,
    pagination,
    onPaginationChange,
    sorting,
    onSortingChange,
    columnFilters,
    onColumnFiltersChange,
    filter,
    onFilterChange,
    placeholder = "Search…",
    loading = false,
    empty = "No results.",
    rowActions: allRowActions,
    actions,
}: {
    columns: ColumnDef<DataTableFeatures, TData>[];
    data: TData[];
    total: number;
    pagination: PaginationState;
    onPaginationChange: (
        updater: PaginationState | ((old: PaginationState) => PaginationState)
    ) => void;
    sorting?: SortingState;
    onSortingChange?: (
        updater: SortingState | ((old: SortingState) => SortingState)
    ) => void;
    columnFilters?: ColumnFiltersState;
    onColumnFiltersChange?: (
        updater:
            | ColumnFiltersState
            | ((old: ColumnFiltersState) => ColumnFiltersState)
    ) => void;
    filter?: string;
    onFilterChange?: (value: string) => void;
    placeholder?: string;
    loading?: boolean;
    empty?: string;
    rowActions?: (row: TData) => DataTableRowAction[];
    /** Table-level actions (create, export). Sits opposite the search. */
    actions?: ReactNode;
}) {
    const rowActions =
        allRowActions &&
        ((row: TData) => allRowActions(row).filter((a) => !a.hidden));
    const tableColumns = rowActions
        ? [
              {
                  id: "_actions",
                  enableSorting: false,
                  header: "Actions",
                  cell: ({ row }) => (
                      <RowActionsMenu
                          items={rowActions(row.original)}
                          testId={`row-actions-${row.index}`}
                      />
                  ),
              } satisfies ColumnDef<DataTableFeatures, TData>,
              ...columns,
          ]
        : columns;
    const table = useTable({
        features,
        columns: tableColumns,
        data,
        manualPagination: true,
        manualSorting: true,
        manualFiltering: true,
        enableSorting: Boolean(onSortingChange),
        enableMultiSort: false,
        autoResetPageIndex: false,
        rowCount: total,
        state: {
            pagination,
            sorting: sorting ?? [],
            columnFilters: columnFilters ?? [],
        },
        onPaginationChange,
        onSortingChange,
        onColumnFiltersChange,
    });
    const rows = table.getRowModel().rows;
    const canPrev = table.getCanPreviousPage();
    const canNext = table.getCanNextPage();
    const pageCount = table.getPageCount();
    const showPageSize = total > 10 || pagination.pageSize !== 10;
    const showPager = showPageSize || canPrev || canNext;

    return (
        <TooltipProvider delay={0}>
            <div aria-busy={loading || undefined}>
                {onFilterChange || actions ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 py-4">
                        {onFilterChange ? (
                            <div className="relative w-full max-w-sm">
                                <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
                                <Input
                                    aria-label={placeholder}
                                    className="pl-8"
                                    data-testid="table-filter"
                                    onChange={(event) =>
                                        onFilterChange(event.target.value)
                                    }
                                    placeholder={placeholder}
                                    value={filter ?? ""}
                                />
                            </div>
                        ) : null}
                        {actions ? (
                            <div
                                className="ml-auto flex items-center gap-2"
                                data-testid="table-actions"
                            >
                                {actions}
                            </div>
                        ) : null}
                    </div>
                ) : null}
                <div className="rounded-md border">
                    <Table>
                        <TableHeader>
                            {table.getHeaderGroups().map((headerGroup) => (
                                <TableRow key={headerGroup.id}>
                                    {headerGroup.headers.map((header) => {
                                        const sorted =
                                            header.column.getIsSorted();
                                        return (
                                            <TableHead
                                                aria-sort={
                                                    header.column.getCanSort()
                                                        ? sorted === "asc"
                                                            ? "ascending"
                                                            : sorted === "desc"
                                                              ? "descending"
                                                              : "none"
                                                        : undefined
                                                }
                                                key={header.id}
                                            >
                                                {header.isPlaceholder ? null : (
                                                    <div className="flex items-center gap-1">
                                                        <table.FlexRender
                                                            header={header}
                                                        />
                                                        {onColumnFiltersChange ? (
                                                            <ColumnFilter
                                                                column={
                                                                    header.column
                                                                }
                                                            />
                                                        ) : null}
                                                    </div>
                                                )}
                                            </TableHead>
                                        );
                                    })}
                                </TableRow>
                            ))}
                        </TableHeader>
                        <TableBody>
                            {loading && !rows.length ? (
                                ["s1", "s2", "s3", "s4", "s5"].map((id) => (
                                    <TableRow aria-hidden key={id}>
                                        <TableCell colSpan={columns.length}>
                                            <div className="bg-muted h-4 animate-pulse rounded" />
                                        </TableCell>
                                    </TableRow>
                                ))
                            ) : rows.length ? (
                                rows.map((row) => {
                                    const items =
                                        rowActions?.(row.original) ?? [];
                                    const cells = row
                                        .getAllCells()
                                        .map((cell) => (
                                            <TableCell key={cell.id}>
                                                <table.FlexRender cell={cell} />
                                            </TableCell>
                                        ));
                                    if (!items.length) {
                                        return (
                                            <TableRow
                                                data-testid={`table-row-${row.index}`}
                                                key={row.id}
                                            >
                                                {cells}
                                            </TableRow>
                                        );
                                    }
                                    return (
                                        <ContextMenu.Root key={row.id}>
                                            <ContextMenu.Trigger
                                                render={
                                                    <TableRow
                                                        data-testid={`table-row-${row.index}`}
                                                    />
                                                }
                                            >
                                                {cells}
                                            </ContextMenu.Trigger>
                                            <ContextMenu.Portal>
                                                <ContextMenu.Positioner
                                                    className="isolate z-50 outline-none"
                                                    sideOffset={4}
                                                >
                                                    <ContextMenu.Popup className="bg-popover text-popover-foreground ring-foreground/10 z-50 min-w-32 origin-(--transform-origin) rounded-lg p-1 shadow-md ring-1">
                                                        {items.map((item) => (
                                                            <ContextMenu.Item
                                                                className={
                                                                    item.variant ===
                                                                    "destructive"
                                                                        ? "text-destructive focus:bg-destructive/10 flex cursor-default items-center gap-1.5 rounded-md px-1.5 py-1 text-sm outline-hidden select-none [&_svg]:size-4 [&_svg]:shrink-0"
                                                                        : "focus:bg-accent focus:text-accent-foreground flex cursor-default items-center gap-1.5 rounded-md px-1.5 py-1 text-sm outline-hidden select-none [&_svg]:size-4 [&_svg]:shrink-0"
                                                                }
                                                                data-testid={
                                                                    item.testId
                                                                }
                                                                disabled={
                                                                    item.disabled
                                                                }
                                                                key={item.label}
                                                                onClick={() =>
                                                                    item.onSelect()
                                                                }
                                                            >
                                                                {item.icon}
                                                                {item.label}
                                                            </ContextMenu.Item>
                                                        ))}
                                                    </ContextMenu.Popup>
                                                </ContextMenu.Positioner>
                                            </ContextMenu.Portal>
                                        </ContextMenu.Root>
                                    );
                                })
                            ) : (
                                <TableRow>
                                    <TableCell
                                        className="h-24 text-center"
                                        colSpan={columns.length}
                                    >
                                        <span data-testid="table-empty">
                                            {empty}
                                        </span>
                                    </TableCell>
                                </TableRow>
                            )}
                        </TableBody>
                    </Table>
                </div>
                {showPager ? (
                    <div className="flex items-center justify-end gap-2 py-4">
                        {showPageSize ? (
                            <select
                                aria-label="Rows per page"
                                className="border-input h-8 rounded-lg border bg-transparent px-2 text-sm"
                                data-testid="table-page-size"
                                onChange={(event) => {
                                    onPaginationChange({
                                        pageIndex: 0,
                                        pageSize: Number(event.target.value),
                                    });
                                }}
                                value={pagination.pageSize}
                            >
                                {[10, 20, 50, 100].map((n) => (
                                    <option key={n} value={n}>
                                        {n}
                                    </option>
                                ))}
                            </select>
                        ) : null}
                        {pageCount > 1 ? (
                            <span
                                className="text-muted-foreground text-sm"
                                data-testid="table-page"
                            >
                                Page {pagination.pageIndex + 1} of {pageCount}
                            </span>
                        ) : null}
                        {canPrev ? (
                            <Button
                                data-testid="table-prev"
                                onClick={() => table.previousPage()}
                                size="sm"
                                variant="outline"
                            >
                                Previous
                            </Button>
                        ) : null}
                        {canNext ? (
                            <Button
                                data-testid="table-next"
                                onClick={() => table.nextPage()}
                                size="sm"
                                variant="outline"
                            >
                                Next
                            </Button>
                        ) : null}
                    </div>
                ) : null}
            </div>
        </TooltipProvider>
    );
}
