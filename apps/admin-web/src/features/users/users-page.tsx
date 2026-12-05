import { byUrl, createUser, errorMessage } from "@propfirmcore/api-client";
import { createUserBodySchema } from "@propfirmcore/contracts/users";
import { Button } from "@propfirmcore/ui/components/button";
import {
    Card,
    CardContent,
    CardHeader,
    CardTitle,
} from "@propfirmcore/ui/components/card";
import { Input } from "@propfirmcore/ui/components/input";
import { Label } from "@propfirmcore/ui/components/label";
import { formatEnum } from "@propfirmcore/ui/lib/format";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { type FormEvent, useState } from "react";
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
            setCreating(false);
            await qc.invalidateQueries({ predicate: byUrl("/users") });
            await qc.invalidateQueries({ predicate: byUrl("/roles") });
        },
        onError: (error) => setError(errorMessage(error, "Create failed")),
    });

    function submit(e: FormEvent<HTMLFormElement>) {
        e.preventDefault();
        setError(null);
        const fd = new FormData(e.currentTarget);
        const parsed = createUserBodySchema.safeParse({
            email: String(fd.get("email") ?? ""),
            name: String(fd.get("name") ?? ""),
            password: String(fd.get("password") ?? ""),
            role: String(fd.get("role") ?? ""),
        });
        if (!parsed.success) {
            setError(parsed.error.issues[0]?.message ?? "Invalid");
            return;
        }
        create.mutate(parsed.data);
    }

    return (
        <section className="space-y-3" data-testid="users-heading">
            {creating ? (
                <Card>
                    <CardHeader>
                        <CardTitle>Create user</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <form
                            className="grid gap-3 sm:grid-cols-2"
                            onSubmit={(ev) => void submit(ev)}
                        >
                            <div className="space-y-1">
                                <Label htmlFor="user-email">Email</Label>
                                <Input
                                    id="user-email"
                                    name="email"
                                    type="email"
                                    data-testid="user-create-email"
                                    required
                                />
                            </div>
                            <div className="space-y-1">
                                <Label htmlFor="user-name">Name</Label>
                                <Input
                                    id="user-name"
                                    name="name"
                                    data-testid="user-create-name"
                                    required
                                />
                            </div>
                            <div className="space-y-1">
                                <Label htmlFor="user-password">Password</Label>
                                <Input
                                    id="user-password"
                                    name="password"
                                    type="password"
                                    data-testid="user-create-password"
                                    required
                                />
                            </div>
                            <div className="space-y-1">
                                <Label htmlFor="user-role">Role</Label>
                                <select
                                    id="user-role"
                                    name="role"
                                    className={selectClass}
                                    data-testid="user-create-role"
                                    defaultValue="trader"
                                >
                                    {assignable.map((name) => (
                                        <option key={name} value={name}>
                                            {formatEnum(name)}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div className="sm:col-span-2">
                                <Button
                                    type="submit"
                                    data-testid="user-create-submit"
                                >
                                    Save
                                </Button>
                            </div>
                        </form>
                    </CardContent>
                </Card>
            ) : null}
            <UsersTable
                meId={me.id}
                actions={
                    can("user", "create") && (
                        <Button
                            data-testid="user-create"
                            aria-expanded={creating}
                            onClick={() => setCreating((v) => !v)}
                        >
                            <Plus />
                            Add user
                        </Button>
                    )
                }
            />
        </section>
    );
}
