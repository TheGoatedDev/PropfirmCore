import type { Actor } from "@propfirmcore/access/server";
import type { Db } from "@propfirmcore/db";
import { session, user } from "@propfirmcore/db";
import { eq } from "drizzle-orm";
import { err, ok, ResultAsync } from "neverthrow";
import { banPlan, userOut } from "@/modules/users/domain/scope.ts";
import {
    anotherAdmin,
    byId,
    lockUserAdmin,
} from "@/modules/users/infrastructure/users.repo.ts";

export type SetUserBannedError = "forbidden" | "not_found" | "last_admin";

export function setUserBanned(
    db: Db,
    who: Actor,
    id: string,
    banned: boolean
): ResultAsync<ReturnType<typeof userOut>, SetUserBannedError> {
    return new ResultAsync(
        db.transaction(async (tx) => {
            await lockUserAdmin(tx);
            const target = await byId(tx, id);
            const plan = banPlan(who, target);
            if (plan.isErr()) {
                return err(plan.error);
            }
            if (
                banned &&
                target?.role === "admin" &&
                !(await anotherAdmin(tx, id))
            ) {
                return err("last_admin" as const);
            }
            await tx.update(user).set({ banned }).where(eq(user.id, id));
            if (banned) {
                await tx.delete(session).where(eq(session.userId, id));
            }
            const row = await byId(tx, id);
            if (!row) {
                return err("not_found" as const);
            }
            return ok(userOut(row));
        })
    );
}
