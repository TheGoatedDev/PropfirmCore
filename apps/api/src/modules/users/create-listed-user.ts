import { type Actor, createStaffUser } from "@propfirmcore/access/server";
import type { Db } from "@propfirmcore/db";
import type { Auth } from "@/shared/auth.ts";
import { createPlan, userOut } from "./scope.ts";
import { byId } from "./users.repo.ts";

export async function createListedUser(
    db: Db,
    auth: Auth,
    who: Actor,
    input: {
        email: string;
        name: string;
        password: string;
        role: string;
    },
): Promise<
    | { status: "ok"; user: ReturnType<typeof userOut> }
    | { status: "forbidden" }
    | { status: "badRequest" }
    | { status: "exists" }
> {
    const plan = createPlan(who, input);
    if (!plan.ok) return { status: plan.error };
    const created = await createStaffUser(auth, {
        email: input.email,
        password: input.password,
        name: input.name,
        role: input.role,
    });
    if (!created) return { status: "exists" };
    const row = await byId(db, created.id);
    if (!row) return { status: "badRequest" };
    return { status: "ok", user: userOut(row) };
}
