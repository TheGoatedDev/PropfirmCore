import type { Actor } from "@propfirmcore/access/server";
import { type Db, session, user } from "@propfirmcore/db";
import { eq } from "drizzle-orm";
import { banPlan, userOut } from "./scope.ts";
import { anotherAdmin, byId, lockUserAdmin } from "./users.repo.ts";

export async function setUserBanned(
    db: Db,
    who: Actor,
    id: string,
    banned: boolean,
): Promise<
    | { status: "ok"; user: ReturnType<typeof userOut> }
    | { status: "forbidden" }
    | { status: "notFound" }
    | { status: "lastAdmin" }
> {
    return db.transaction(async (tx) => {
        await lockUserAdmin(tx);
        const target = await byId(tx, id);
        const plan = banPlan(who, target);
        if (!plan.ok) return { status: plan.error };
        if (
            banned &&
            target?.role === "admin" &&
            !(await anotherAdmin(tx, id))
        ) {
            return { status: "lastAdmin" };
        }
        await tx.update(user).set({ banned }).where(eq(user.id, id));
        if (banned) {
            await tx.delete(session).where(eq(session.userId, id));
        }
        const row = await byId(tx, id);
        if (!row) return { status: "notFound" };
        return { status: "ok", user: userOut(row) };
    });
}
