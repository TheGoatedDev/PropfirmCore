import type { Actor } from "@propfirmcore/access/server";
import type { Db } from "@propfirmcore/db";
import { user } from "@propfirmcore/db";
import { eq } from "drizzle-orm";
import { err, ok, ResultAsync } from "neverthrow";
import { setRolePlan, userOut } from "@/modules/users/domain/scope.ts";
import {
    anotherAdmin,
    byId,
    lockUserAdmin,
} from "@/modules/users/infrastructure/users.repo.ts";

export type SetUserRoleError =
    | "forbidden"
    | "not_found"
    | "unknown_role"
    | "last_admin";

export function setUserRole(
    db: Db,
    who: Actor,
    id: string,
    role: string
): ResultAsync<ReturnType<typeof userOut>, SetUserRoleError> {
    return new ResultAsync(
        db.transaction(async (tx) => {
            await lockUserAdmin(tx);
            const target = await byId(tx, id);
            const plan = setRolePlan(who, target, role);
            if (plan.isErr()) {
                return err(plan.error);
            }
            if (
                target?.role === "admin" &&
                role !== "admin" &&
                !(await anotherAdmin(tx, id))
            ) {
                return err("last_admin" as const);
            }
            await tx.update(user).set({ role }).where(eq(user.id, id));
            const row = await byId(tx, id);
            if (!row) {
                return err("not_found" as const);
            }
            return ok(userOut(row));
        })
    );
}
