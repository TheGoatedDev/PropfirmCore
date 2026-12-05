import { type Actor, createStaffUser } from "@propfirmcore/access/server";
import type { Db } from "@propfirmcore/db";
import { err, ok, type ResultAsync, safeTry } from "neverthrow";
import type { Auth } from "@/shared/auth.ts";
import { createPlan, userOut } from "./scope.ts";
import { byId } from "./users.repo.ts";

export type CreateListedUserError = "forbidden" | "bad_request" | "exists";

export function createListedUser(
    db: Db,
    auth: Auth,
    who: Actor,
    input: {
        email: string;
        name: string;
        password: string;
        role: string;
    },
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
        if (!row) return err("bad_request" as const);
        return ok(userOut(row));
    });
}
