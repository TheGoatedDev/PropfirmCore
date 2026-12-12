import { zodResolver } from "@hookform/resolvers/zod";
import { hasPermission, within } from "@propfirmcore/access";
import {
    byUrl,
    createRole,
    deleteRole,
    errorMessage,
    listRolesQueryKey,
    replaceRole,
} from "@propfirmcore/api-client";
import {
    catalog,
    createRoleBodySchema,
    type Permissions,
    type Resource,
    resources,
} from "@propfirmcore/contracts/roles";
import { Badge } from "@propfirmcore/ui/components/badge";
import { Button } from "@propfirmcore/ui/components/button";
import {
    Card,
    CardContent,
    CardHeader,
    CardTitle,
} from "@propfirmcore/ui/components/card";
import { Checkbox } from "@propfirmcore/ui/components/checkbox";
import { useConfirm } from "@propfirmcore/ui/components/confirm-dialog";
import {
    createDataTableColumnHelper,
    DataTable,
    type PaginationState,
} from "@propfirmcore/ui/components/data-table";
import {
    Form,
    FormField,
    FormItem,
    FormLabel,
    FormMessage,
} from "@propfirmcore/ui/components/form";
import { Input } from "@propfirmcore/ui/components/input";
import { toast } from "@propfirmcore/ui/components/sonner";
import { formatEnum } from "@propfirmcore/ui/lib/format";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { useCan, useMe } from "@/hooks/use-access.ts";
import { useUi } from "@/hooks/use-ui.ts";
import { fetchRoles } from "@/lib/api.ts";

type Role = Awaited<ReturnType<typeof fetchRoles>>[number];
type RoleBody = z.infer<typeof createRoleBodySchema>;
type Draft = {
    id?: string;
    name: string;
    permissions: Permissions;
    editing: boolean;
};

const col = createDataTableColumnHelper<Role>();

function count(p: Permissions): number {
    return resources.reduce((n, r) => n + (p[r]?.length ?? 0), 0);
}

function toggle(
    p: Permissions,
    resource: Resource,
    action: string,
    on: boolean,
): Permissions {
    const current = (p[resource] ?? []) as readonly string[];
    const next = on
        ? [...current, action]
        : current.filter((a) => a !== action);
    return { ...p, [resource]: next };
}

export function RolesPage() {
    const me = useMe();
    const can = useCan();
    const setError = useUi((s) => s.setError);
    const confirm = useConfirm();
    const qc = useQueryClient();
    const [draft, setDraft] = useState<Draft | null>(null);
    const [pagination, setPagination] = useState<PaginationState>({
        pageIndex: 0,
        pageSize: 10,
    });
    const roles = useQuery({
        queryKey: listRolesQueryKey(),
        queryFn: fetchRoles,
    });
    const canWrite = can("role", "write");
    const editable = (r: Role) =>
        canWrite &&
        !r.builtin &&
        r.name !== me.role &&
        within(r.permissions, me.permissions);

    const save = useMutation({
        mutationFn: async (d: Draft) => {
            const permissions = d.permissions as Role["permissions"];
            if (d.editing && d.id) {
                await replaceRole({
                    path: { id: d.id },
                    body: { permissions },
                });
            } else {
                await createRole({ body: { name: d.name, permissions } });
            }
        },
        onSuccess: async (_, d) => {
            toast.success(d.editing ? "Role saved" : "Role created");
            setDraft(null);
            await qc.invalidateQueries({ predicate: byUrl("/roles") });
        },
        onError: (error) => setError(errorMessage(error, "Save failed")),
    });

    const remove = useMutation({
        mutationFn: async (id: string) => {
            await deleteRole({ path: { id } });
        },
        onSuccess: async () => {
            toast.success("Role deleted");
            await qc.invalidateQueries({ predicate: byUrl("/roles") });
        },
        onError: (error) => setError(errorMessage(error, "Delete failed")),
    });

    // The API's create body; an edit keeps the name it opened with.
    const form = useForm<RoleBody>({
        resolver: zodResolver(createRoleBodySchema),
        values: draft
            ? {
                  name: draft.name,
                  // Permissions is readonly in contracts; the form edits a copy.
                  permissions: draft.permissions as RoleBody["permissions"],
              }
            : { name: "", permissions: {} },
    });

    function submit(input: RoleBody) {
        if (!draft) return;
        setError(null);
        save.mutate({ ...input, id: draft.id, editing: draft.editing });
    }

    const rows = roles.data ?? [];
    const pageRows = rows.slice(
        pagination.pageIndex * pagination.pageSize,
        (pagination.pageIndex + 1) * pagination.pageSize,
    );

    return (
        <section className="space-y-3" data-testid="roles-heading">
            {roles.isError ? (
                <p>{errorMessage(roles.error, "Could not load roles")}</p>
            ) : null}
            {draft ? (
                <Card>
                    <CardHeader>
                        <CardTitle>
                            {draft.editing
                                ? `Edit ${formatEnum(draft.name)}`
                                : "Add role"}
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        <Form {...form}>
                            <form
                                className="space-y-4"
                                noValidate
                                onSubmit={form.handleSubmit(submit)}
                            >
                                {draft.editing ? null : (
                                    <FormField
                                        control={form.control}
                                        name="name"
                                        render={({ field, fieldState }) => (
                                            <FormItem className="max-w-sm">
                                                <FormLabel htmlFor="role-name">
                                                    Name
                                                </FormLabel>
                                                <Input
                                                    id="role-name"
                                                    data-testid="role-name"
                                                    placeholder="support-lead"
                                                    aria-invalid={
                                                        fieldState.invalid ||
                                                        undefined
                                                    }
                                                    {...field}
                                                />
                                                <FormMessage>
                                                    {fieldState.error
                                                        ? "Lowercase letters, digits, and dashes"
                                                        : null}
                                                </FormMessage>
                                            </FormItem>
                                        )}
                                    />
                                )}
                                <FormField
                                    control={form.control}
                                    name="permissions"
                                    render={({ field }) => (
                                        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                                            {resources.map((r) => (
                                                <fieldset
                                                    key={r}
                                                    className="space-y-2"
                                                >
                                                    <legend className="text-sm font-medium">
                                                        {formatEnum(r)}
                                                    </legend>
                                                    {catalog[r].map((a) => {
                                                        const id = `perm-${r}-${a}`;
                                                        const held =
                                                            hasPermission(
                                                                me.permissions,
                                                                r,
                                                                a,
                                                            );
                                                        return (
                                                            <label
                                                                key={a}
                                                                htmlFor={id}
                                                                className="flex items-center gap-2 text-sm has-disabled:text-muted-foreground"
                                                            >
                                                                <Checkbox
                                                                    id={id}
                                                                    data-testid={
                                                                        id
                                                                    }
                                                                    disabled={
                                                                        !held
                                                                    }
                                                                    checked={hasPermission(
                                                                        field.value,
                                                                        r,
                                                                        a,
                                                                    )}
                                                                    onCheckedChange={(
                                                                        v,
                                                                    ) =>
                                                                        field.onChange(
                                                                            toggle(
                                                                                field.value,
                                                                                r,
                                                                                a,
                                                                                v ===
                                                                                    true,
                                                                            ),
                                                                        )
                                                                    }
                                                                />
                                                                {formatEnum(a)}
                                                            </label>
                                                        );
                                                    })}
                                                </fieldset>
                                            ))}
                                        </div>
                                    )}
                                />
                                <p className="text-sm text-muted-foreground">
                                    You can only grant Permissions your own Role
                                    holds.
                                </p>
                                <div className="flex gap-2">
                                    <Button
                                        type="submit"
                                        data-testid="role-save"
                                        disabled={save.isPending}
                                    >
                                        Save
                                    </Button>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        onClick={() => setDraft(null)}
                                    >
                                        Cancel
                                    </Button>
                                </div>
                            </form>
                        </Form>
                    </CardContent>
                </Card>
            ) : null}
            <DataTable
                actions={
                    canWrite && (
                        <Button
                            data-testid="role-create"
                            aria-expanded={draft !== null && !draft.editing}
                            onClick={() =>
                                setDraft(
                                    draft && !draft.editing
                                        ? null
                                        : {
                                              name: "",
                                              permissions: {},
                                              editing: false,
                                          },
                                )
                            }
                        >
                            <Plus />
                            Add role
                        </Button>
                    )
                }
                columns={col.columns([
                    col.accessor("name", {
                        header: "Name",
                        enableSorting: false,
                        cell: ({ row }) => (
                            <span className="flex items-center gap-2">
                                {formatEnum(row.original.name)}
                                {row.original.builtin ? (
                                    <Badge variant="secondary">Builtin</Badge>
                                ) : null}
                            </span>
                        ),
                    }),
                    col.accessor("permissions", {
                        header: "Permissions",
                        enableSorting: false,
                        cell: ({ row }) => count(row.original.permissions),
                    }),
                    col.accessor("userCount", {
                        header: "Users",
                        enableSorting: false,
                    }),
                ])}
                data={pageRows}
                total={rows.length}
                pagination={pagination}
                onPaginationChange={(updater) =>
                    setPagination(
                        typeof updater === "function"
                            ? updater(pagination)
                            : updater,
                    )
                }
                loading={roles.isFetching}
                rowActions={(row) => [
                    {
                        label: "Edit",
                        icon: <Pencil />,
                        testId: `role-edit-${row.name}`,
                        hidden: !editable(row),
                        onSelect: () =>
                            setDraft({
                                id: row.id,
                                name: row.name,
                                permissions: row.permissions,
                                editing: true,
                            }),
                    },
                    {
                        label: "Delete",
                        icon: <Trash2 />,
                        variant: "destructive",
                        testId: `role-delete-${row.name}`,
                        hidden: !editable(row),
                        disabled: row.userCount > 0,
                        onSelect: async () => {
                            const ok = await confirm({
                                title: `Delete ${formatEnum(row.name)}?`,
                                description:
                                    "Nobody holds this Role. It cannot be restored.",
                                confirmLabel: "Delete role",
                                variant: "destructive",
                            });
                            if (!ok) return;
                            setError(null);
                            remove.mutate(row.id);
                        },
                    },
                ]}
            />
        </section>
    );
}
