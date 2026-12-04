import {
    type Actor,
    createRole,
    deleteRole,
    listRoles,
    updateRole,
} from "@propfirmcore/access/server";
import type { Permissions } from "@propfirmcore/contracts/roles";
import type { Infra } from "@/container.ts";

export function makeRoles({ db, auth }: Pick<Infra, "db" | "auth">) {
    return {
        list: (who: Actor) => listRoles(db, auth, who),
        create: (
            who: Actor,
            input: { name: string; permissions: Permissions },
        ) => createRole(db, who, input),
        update: (
            who: Actor,
            name: string,
            input: { permissions: Permissions },
        ) => updateRole(db, auth, who, name, input),
        remove: (who: Actor, name: string) => deleteRole(db, auth, who, name),
    };
}

export type Roles = ReturnType<typeof makeRoles>;
