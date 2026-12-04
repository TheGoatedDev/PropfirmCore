import type { Actor } from "@propfirmcore/access/server";
import type { Infra } from "@/container.ts";
import { createListedUser } from "./create-listed-user.ts";
import { setUserBanned } from "./set-user-banned.ts";
import { setUserRole } from "./set-user-role.ts";

export function makeUsers({ db, auth }: Pick<Infra, "db" | "auth">) {
    return {
        create: (who: Actor, input: Parameters<typeof createListedUser>[3]) =>
            createListedUser(db, auth, who, input),
        setBanned: (who: Actor, id: string, banned: boolean) =>
            setUserBanned(db, who, id, banned),
        setRole: (who: Actor, id: string, role: string) =>
            setUserRole(db, who, id, role),
    };
}

export type Users = ReturnType<typeof makeUsers>;
