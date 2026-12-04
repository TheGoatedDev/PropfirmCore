import type { Actor } from "@propfirmcore/access/server";
import { type Db, user } from "@propfirmcore/db";
import { eq } from "drizzle-orm";
import { setRolePlan, userOut } from "./scope.ts";
import { anotherAdmin, byId, lockUserAdmin } from "./users.repo.ts";

export async function setUserRole(
    db: Db,
    who: Actor,
    id: string,
    role: string,
): Promise<
    | { status: "ok"; user: ReturnType<typeof userOut> }
    | { status: "forbidden" }
    | { status: "notFound" }
    | { status: "badRequest" }
    | { status: "lastAdmin" }
> {
    return db.transaction(async (tx) => {
        await lockUserAdmin(tx);
        const target = await byId(tx, id);
        const plan = setRolePlan(who, target, role);
        if (!plan.ok) return { status: plan.error };
        if (
            target?.role === "admin" &&
            role !== "admin" &&
            !(await anotherAdmin(tx, id))
        ) {
            return { status: "lastAdmin" };
        }
        await tx.update(user).set({ role }).where(eq(user.id, id));
        const row = await byId(tx, id);
        if (!row) return { status: "notFound" };
        return { status: "ok", user: userOut(row) };
    });
}
