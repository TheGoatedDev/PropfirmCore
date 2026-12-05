import {
    type Actor,
    createRole,
    deleteRole,
    listRoles,
    updateRole,
} from "@propfirmcore/access/server";
import type { Permissions } from "@propfirmcore/contracts/roles";
import { event } from "@propfirmcore/telemetry";
import type { Infra } from "@/container.ts";

export function makeRoles({ db, auth }: Pick<Infra, "db" | "auth">) {
    return {
        list: (who: Actor) =>
            listRoles(db, auth, who).map((roles) => {
                event.set({ "app.role.count": roles.length });
                return roles;
            }),
        create: (
            who: Actor,
            input: { name: string; permissions: Permissions },
        ) => {
            event.set({ "app.role.name": input.name });
            return createRole(db, who, input);
        },
        update: (
            who: Actor,
            name: string,
            input: { permissions: Permissions },
        ) => {
            event.set({ "app.role.name": name });
            return updateRole(db, auth, who, name, input);
        },
        remove: (who: Actor, name: string) => {
            event.set({ "app.role.name": name });
            return deleteRole(db, auth, who, name);
        },
    };
}

export type Roles = ReturnType<typeof makeRoles>;
