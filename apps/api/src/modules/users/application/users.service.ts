import type { Actor } from "@propfirmcore/access/server";
import { event } from "@propfirmcore/telemetry";
import type { Infra } from "@/container.ts";
import { createListedUser } from "@/modules/users/application/create-listed-user.ts";
import { setUserBanned } from "@/modules/users/application/set-user-banned.ts";
import { setUserRole } from "@/modules/users/application/set-user-role.ts";

export function makeUsers({ db, auth }: Pick<Infra, "db" | "auth">) {
    return {
        create: (who: Actor, input: Parameters<typeof createListedUser>[3]) => {
            event.set({ "app.role.name": input.role });
            return createListedUser(db, auth, who, input).map((user) => {
                event.set({ "app.target_user.id": user.id });
                return user;
            });
        },
        setBanned: (who: Actor, id: string, banned: boolean) => {
            event.set({ "app.target_user.id": id, "app.user.banned": banned });
            return setUserBanned(db, who, id, banned);
        },
        setRole: (who: Actor, id: string, role: string) => {
            event.set({ "app.target_user.id": id, "app.role.name": role });
            return setUserRole(db, who, id, role);
        },
    };
}

export type Users = ReturnType<typeof makeUsers>;
