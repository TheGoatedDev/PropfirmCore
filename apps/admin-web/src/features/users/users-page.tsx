import { zodResolver } from "@hookform/resolvers/zod";
import { byUrl, createUser, errorMessage } from "@propfirmcore/api-client";
import { createUserBodySchema } from "@propfirmcore/contracts/users";
import { Button } from "@propfirmcore/ui/components/button";
import {
    Card,
    CardContent,
    CardHeader,
    CardTitle,
} from "@propfirmcore/ui/components/card";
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
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { UsersTable } from "@/features/users/users-table.tsx";
import { useAssignableRoles, useCan, useMe } from "@/hooks/use-access.ts";
import { useUi } from "@/hooks/use-ui.ts";

const selectClass =
    "h-8 rounded-lg border border-input bg-transparent px-2 text-sm";

export function UsersPage() {
    const me = useMe();
    const can = useCan();
    const assignable = useAssignableRoles();
    const setError = useUi((s) => s.setError);
    const qc = useQueryClient();
    const [creating, setCreating] = useState(false);

    const create = useMutation({
        mutationFn: async (input: z.infer<typeof createUserBodySchema>) => {
            await createUser({ body: input });
        },
        onSuccess: async () => {
            toast.success("User created");
            setCreating(false);
            await qc.invalidateQueries({ predicate: byUrl("/users") });
            await qc.invalidateQueries({ predicate: byUrl("/roles") });
        },
        onError: (error) => setError(errorMessage(error, "Create failed")),
    });

    const form = useForm<z.infer<typeof createUserBodySchema>>({
        resolver: zodResolver(createUserBodySchema),
        defaultValues: { email: "", name: "", password: "", role: "trader" },
    });

    function submit(input: z.infer<typeof createUserBodySchema>) {
        setError(null);
        create.mutate(input);
    }

    return (
        <section className="space-y-3" data-testid="users-heading">
            {creating ? (
                <Card>
                    <CardHeader>
                        <CardTitle>Create user</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <Form {...form}>
                            <form
                                className="grid gap-3 sm:grid-cols-2"
                                noValidate
                                onSubmit={form.handleSubmit(submit)}
                            >
                                <FormField
                                    control={form.control}
                                    name="email"
                                    render={({ field, fieldState }) => (
                                        <FormItem>
                                            <FormLabel htmlFor="user-email">
                                                Email
                                            </FormLabel>
                                            <Input
                                                aria-invalid={
                                                    fieldState.invalid ||
                                                    undefined
                                                }
                                                data-testid="user-create-email"
                                                id="user-email"
                                                type="email"
                                                {...field}
                                            />
                                            <FormMessage>
                                                {fieldState.error?.message}
                                            </FormMessage>
                                        </FormItem>
                                    )}
                                />
                                <FormField
                                    control={form.control}
                                    name="name"
                                    render={({ field, fieldState }) => (
                                        <FormItem>
                                            <FormLabel htmlFor="user-name">
                                                Name
                                            </FormLabel>
                                            <Input
                                                aria-invalid={
                                                    fieldState.invalid ||
                                                    undefined
                                                }
                                                data-testid="user-create-name"
                                                id="user-name"
                                                {...field}
                                            />
                                            <FormMessage>
                                                {fieldState.error?.message}
                                            </FormMessage>
                                        </FormItem>
                                    )}
                                />
                                <FormField
                                    control={form.control}
                                    name="password"
                                    render={({ field, fieldState }) => (
                                        <FormItem>
                                            <FormLabel htmlFor="user-password">
                                                Password
                                            </FormLabel>
                                            <Input
                                                aria-invalid={
                                                    fieldState.invalid ||
                                                    undefined
                                                }
                                                data-testid="user-create-password"
                                                id="user-password"
                                                type="password"
                                                {...field}
                                            />
                                            <FormMessage>
                                                {fieldState.error?.message}
                                            </FormMessage>
                                        </FormItem>
                                    )}
                                />
                                <FormField
                                    control={form.control}
                                    name="role"
                                    render={({ field }) => (
                                        <FormItem>
                                            <FormLabel htmlFor="user-role">
                                                Role
                                            </FormLabel>
                                            <select
                                                className={selectClass}
                                                data-testid="user-create-role"
                                                id="user-role"
                                                {...field}
                                            >
                                                {assignable.map((name) => (
                                                    <option
                                                        key={name}
                                                        value={name}
                                                    >
                                                        {formatEnum(name)}
                                                    </option>
                                                ))}
                                            </select>
                                        </FormItem>
                                    )}
                                />
                                <div className="sm:col-span-2">
                                    <Button
                                        data-testid="user-create-submit"
                                        type="submit"
                                    >
                                        Save
                                    </Button>
                                </div>
                            </form>
                        </Form>
                    </CardContent>
                </Card>
            ) : null}
            <UsersTable
                actions={
                    can("user", "create") && (
                        <Button
                            aria-expanded={creating}
                            data-testid="user-create"
                            onClick={() => setCreating((v) => !v)}
                        >
                            <Plus />
                            Add user
                        </Button>
                    )
                }
                meId={me.id}
            />
        </section>
    );
}
