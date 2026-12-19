import type { Actor } from "@propfirmcore/access/server";
import {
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
            input: { name: string; permissions: Permissions }
        ) => {
            event.set({ "app.role.name": input.name });
            return createRole(db, who, input);
        },
        update: (
            who: Actor,
            id: string,
            input: { permissions: Permissions }
        ) => {
            event.set({ "app.role.id": id });
            return updateRole(db, auth, who, id, input);
        },
        remove: (who: Actor, id: string) => {
            event.set({ "app.role.id": id });
            return deleteRole(db, auth, who, id);
        },
    };
}

export type Roles = ReturnType<typeof makeRoles>;
