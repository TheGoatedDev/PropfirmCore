import type { Actor } from "@propfirmcore/access/server";
import { createStaffUser } from "@propfirmcore/access/server";
import type { Db } from "@propfirmcore/db";
import type { ResultAsync } from "neverthrow";
import { ok, safeTry } from "neverthrow";
import { createPlan, userOut } from "@/modules/users/domain/scope.ts";
import { byId } from "@/modules/users/infrastructure/users.repo.ts";
import type { Auth } from "@/shared/auth.ts";

export type CreateListedUserError = "forbidden" | "unknown_role" | "exists";

export function createListedUser(
    db: Db,
    auth: Auth,
    who: Actor,
    input: {
        email: string;
        name: string;
        password: string;
        role: string;
    }
): ResultAsync<ReturnType<typeof userOut>, CreateListedUserError> {
    return safeTry(async function* () {
        yield* createPlan(who, input);
        const created = yield* createStaffUser(auth, {
            email: input.email,
            password: input.password,
            name: input.name,
            role: input.role,
        });
        const row = await byId(db, created.id);
        if (!row) {
            throw new Error("created user not found");
        }
        return ok(userOut(row));
    });
}
