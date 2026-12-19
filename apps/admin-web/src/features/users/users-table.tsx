import {
    banUser,
    byUrl,
    errorMessage,
    listRolesQueryKey,
    listUsers,
    listUsersQueryKey,
    replaceUserRole,
    unbanUser,
} from "@propfirmcore/api-client";
import type { KycAdminView } from "@propfirmcore/contracts/kyc";
import { useConfirm } from "@propfirmcore/ui/components/confirm-dialog";
import type {
    ColumnFiltersState,
    DataTableRowAction,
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
import { getRouteApi } from "@tanstack/react-router";
import { Ban } from "lucide-react";
import type { ChangeEvent, MouseEvent, ReactNode } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { KycStatus } from "@/features/kyc/kyc-status.tsx";
import { nextUserSort } from "@/features/users/users-sort.ts";
import { useAssignableRoles, useCan } from "@/hooks/use-access.ts";
import { useUi } from "@/hooks/use-ui.ts";
import { fetchRoles } from "@/lib/api.ts";

type Updater<T> = T | ((old: T) => T);

interface User extends KycAdminView {
    banned: boolean;
    createdAt: string;
    email: string;
    id: string;
    name: string;
    role: string;
}

const col = createDataTableColumnHelper<User>();
const sortIds = ["email", "createdAt"] as const;
export const userSearchSchema = tableSearchSchema.extend({
    sort: z.enum(sortIds).default("createdAt").catch("createdAt"),
    order: z.enum(["asc", "desc"]).default("desc").catch("desc"),
    role: z.string().optional().catch(undefined),
    banned: z.enum(["true", "false"]).optional().catch(undefined),
});
export const userSearchDefaults = {
    ...tableSearchDefaults,
    sort: "createdAt",
    order: "desc",
} as const;
type UserSearch = z.infer<typeof userSearchSchema>;
const route = getRouteApi("/_app/users");
const selectClass =
    "h-8 rounded-lg border border-input bg-transparent px-2 text-sm";

function stopPropagation(ev: MouseEvent) {
    ev.stopPropagation();
}

function RoleSelect({
    user,
    disabled,
    assignable,
    onPick,
}: {
    user: User;
    disabled: boolean;
    assignable: string[];
    onPick: (id: string, role: string) => void;
}) {
    const roleValue = user.role;
    const reachable = assignable.includes(roleValue);
    const onChange = useCallback(
        (ev: ChangeEvent<HTMLSelectElement>) =>
            onPick(user.id, ev.target.value),
        [onPick, user.id]
    );
    return (
        <select
            className={selectClass}
            data-testid={`user-role-${user.id}`}
            disabled={disabled || !reachable}
            onChange={onChange}
            onClick={stopPropagation}
            value={roleValue}
        >
            {reachable ? null : (
                <option value={roleValue}>{formatEnum(roleValue)}</option>
            )}
            {assignable.map((name) => (
                <option key={name} value={name}>
                    {formatEnum(name)}
                </option>
            ))}
        </select>
    );
}

export function UsersTable({
    meId,
    actions,
}: {
    meId: string;
    actions?: ReactNode;
}) {
    const setError = useUi((s) => s.setError);
    const confirm = useConfirm();
    const can = useCan();
    const roles = useQuery({
        queryKey: listRolesQueryKey(),
        queryFn: fetchRoles,
    });
    const assignable = useAssignableRoles();
    const qc = useQueryClient();
    const search = route.useSearch();
    const { q, pageSize, sort, order, role, banned } = search;
    const page = search.page - 1;
    const navigate = route.useNavigate();
    const setSearch = useCallback(
        (patch: SearchPatch<UserSearch>) =>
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
        () => [{ id: sort, desc: order === "desc" }],
        [sort, order]
    );
    const columnFilters: ColumnFiltersState = useMemo(
        () => [
            ...(role ? [{ id: "role", value: role }] : []),
            ...(banned ? [{ id: "banned", value: banned }] : []),
        ],
        [role, banned]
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

    const userQuery = {
        page: page + 1,
        pageSize,
        q: q || undefined,
        sort: order === "desc" ? (`-${sort}` as const) : sort,
        role: role ?? undefined,
        banned: banned ?? undefined,
    };

    const users = useQuery({
        queryKey: listUsersQueryKey({ query: userQuery }),
        queryFn: () => listUsers({ query: userQuery }),
        placeholderData: keepPreviousData,
    });

    const ban = useMutation({
        mutationFn: async (input: { id: string; banned: boolean }) => {
            const call = input.banned ? banUser : unbanUser;
            await call({ path: { id: input.id } });
        },
        onSuccess: async (_, { banned: nowBanned }) => {
            toast.success(nowBanned ? "User banned" : "User unbanned");
            await qc.invalidateQueries({ predicate: byUrl("/users") });
        },
        onError: (error) => setError(errorMessage(error, "Ban failed")),
    });

    const setRole = useMutation({
        mutationFn: async (input: { id: string; role: string }) => {
            await replaceUserRole({
                path: { id: input.id },
                body: { role: input.role },
            });
        },
        onSuccess: async () => {
            toast.success("Role changed");
            await qc.invalidateQueries({ predicate: byUrl("/users") });
            await qc.invalidateQueries({ predicate: byUrl("/roles") });
        },
        onError: (error) => setError(errorMessage(error, "Role failed")),
    });
    const pickRole = useCallback(
        (id: string, nextRole: string) => {
            setError(null);
            setRole.mutate({ id, role: nextRole });
        },
        [setError, setRole]
    );

    const onColumnFiltersChange = useCallback(
        (updater: Updater<ColumnFiltersState>) => {
            const next =
                typeof updater === "function"
                    ? updater(columnFilters)
                    : updater;
            const roleVal = next.find((f) => f.id === "role")?.value;
            const bannedVal = next.find((f) => f.id === "banned")?.value;
            void setSearch({
                role: typeof roleVal === "string" && roleVal ? roleVal : null,
                banned:
                    bannedVal === "true" || bannedVal === "false"
                        ? bannedVal
                        : null,
                page: 0,
            });
        },
        [columnFilters, setSearch]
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
    const onSortingChange = useCallback(
        (updater: Updater<SortingState>) => {
            const next =
                typeof updater === "function" ? updater(sorting) : updater;
            const { sort: nextSort, order: nextOrder } = nextUserSort(
                sorting,
                next
            );
            void setSearch({
                sort: nextSort,
                order: nextOrder,
                page: 0,
            });
        },
        [sorting, setSearch]
    );
    const rowActions = useCallback(
        (row: User): DataTableRowAction[] => [
            {
                label: row.banned ? "Unban" : "Ban",
                icon: <Ban />,
                variant: row.banned ? "default" : "destructive",
                disabled: row.id === meId,
                testId: `user-ban-${row.id}`,
                hidden: !can("user", "ban"),
                onSelect: async () => {
                    if (
                        !(
                            row.banned ||
                            (await confirm({
                                title: `Ban ${row.email}?`,
                                description:
                                    "They are signed out and cannot sign in until you unban them.",
                                confirmLabel: "Ban user",
                                variant: "destructive",
                            }))
                        )
                    ) {
                        return;
                    }
                    setError(null);
                    ban.mutate({
                        id: row.id,
                        banned: !row.banned,
                    });
                },
            },
        ],
        [ban, can, confirm, meId, setError]
    );

    return (
        <DataTable
            actions={actions}
            columnFilters={columnFilters}
            columns={col.columns([
                col.accessor("email", {
                    header: ({ column }) => (
                        <DataTableColumnHeader column={column} title="Email" />
                    ),
                }),
                col.accessor("name", {
                    enableSorting: false,
                    header: "Name",
                }),
                col.accessor("role", {
                    enableSorting: false,
                    header: "Role",
                    meta: {
                        filter: {
                            variant: "select",
                            options: (roles.data ?? []).map((r) => ({
                                label: formatEnum(r.name),
                                value: r.name,
                            })),
                        },
                    },
                    cell: ({ row }) => (
                        <RoleSelect
                            assignable={assignable}
                            disabled={
                                row.original.id === meId ||
                                !can("user", "set-role")
                            }
                            onPick={pickRole}
                            user={row.original}
                        />
                    ),
                }),
                col.accessor("banned", {
                    enableSorting: false,
                    header: "Banned",
                    meta: {
                        filter: {
                            variant: "select",
                            options: [
                                { label: "Banned", value: "true" },
                                { label: "Active", value: "false" },
                            ],
                        },
                    },
                    cell: ({ row }) =>
                        row.original.banned ? (
                            <StatusBadge status="banned">Banned</StatusBadge>
                        ) : null,
                }),
                col.accessor("kycStatus", {
                    enableSorting: false,
                    header: "KYC",
                    cell: ({ row }) => <KycStatus kyc={row.original} />,
                }),
                col.accessor("createdAt", {
                    header: ({ column }) => (
                        <DataTableColumnHeader
                            column={column}
                            title="Created"
                        />
                    ),
                    cell: ({ row }) => row.original.createdAt.slice(0, 10),
                }),
            ])}
            data={users.data?.data ?? []}
            filter={filter}
            loading={users.isFetching}
            onColumnFiltersChange={onColumnFiltersChange}
            onFilterChange={setFilter}
            onPaginationChange={onPaginationChange}
            onSortingChange={onSortingChange}
            pagination={pagination}
            rowActions={rowActions}
            sorting={sorting}
            total={users.data?.total ?? 0}
        />
    );
}
