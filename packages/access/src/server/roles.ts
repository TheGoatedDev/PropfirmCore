import type { Permissions } from "@propfirmcore/contracts/roles";
import { firmRoles } from "@propfirmcore/db/schema";
import type { AuthContext } from "better-auth";
import { eq, sql } from "drizzle-orm";
import type { Result } from "neverthrow";
import { err, errAsync, ok, ResultAsync, safeTry } from "neverthrow";
import {
    builtinRoles,
    cleanPermissions,
    isBuiltinRole,
    isStaff,
    within,
} from "#/index.ts";
import type { AccessDb } from "./role-cache.ts";
import { loadRoles, permissionsFor, roleHasPermission } from "./role-cache.ts";

export interface Actor {
    id: string;
    role: string;
}

export interface RoleOut {
    builtin: boolean;
    /** CUID2 for a Role made through the API; builtin and older Roles use their name. */
    id: string;
    name: string;
    permissions: Permissions;
    userCount: number;
}

// Only what we call: the full AuthContext is generic over the auth options.
export interface HasAdapter {
    $context: Promise<{ adapter: Pick<AuthContext["adapter"], "count"> }>;
}

export type RoleError = "forbidden" | "not_found" | "exists" | "role_in_use";
type Denied = "forbidden" | "not_found";

async function holders(auth: HasAdapter, name: string): Promise<number> {
    const { adapter } = await auth.$context;
    return adapter.count({
        model: "user",
        where: [{ field: "role", value: name }],
    });
}

// Commit, then reload this process now; other replicas reload on NOTIFY.
async function write(
    db: AccessDb,
    change: (tx: AccessDb) => Promise<unknown>
): Promise<void> {
    await db.transaction(async (tx) => {
        await change(tx);
        await tx.execute(sql`select pg_notify('firm_roles', '')`);
    });
    await loadRoles(db);
}

async function rowOf(db: AccessDb, id: string) {
    const rows = await db
        .select()
        .from(firmRoles)
        .where(eq(firmRoles.id, id))
        .limit(1);
    return rows[0];
}

/** Gate for edit and delete: Role exists, is custom, not yours, within yours. */
function editable(
    db: AccessDb,
    who: Actor,
    id: string
): ResultAsync<{ name: string; permissions: Permissions }, Denied> {
    return new ResultAsync(
        (async () => {
            if (!roleHasPermission(who.role, "role", "write")) {
                return err("forbidden" as const);
            }
            if (isBuiltinRole(id)) {
                return err("forbidden" as const);
            }
            const row = await rowOf(db, id);
            if (!row) {
                return err("not_found" as const);
            }
            if (row.name === who.role) {
                return err("forbidden" as const);
            }
            const permissions = cleanPermissions(row.permissions);
            if (!within(permissions, permissionsFor(who.role))) {
                return err("forbidden" as const);
            }
            return ok({ name: row.name, permissions });
        })()
    );
}

export function listRoles(
    db: AccessDb,
    auth: HasAdapter,
    who: Actor
): ResultAsync<RoleOut[], "forbidden"> {
    if (!isStaff(permissionsFor(who.role))) {
        return errAsync("forbidden");
    }
    return ResultAsync.fromSafePromise(allRoles(db, auth));
}

async function allRoles(db: AccessDb, auth: HasAdapter): Promise<RoleOut[]> {
    const rows = await db.select().from(firmRoles).orderBy(firmRoles.name);
    const all = [
        ...Object.entries(builtinRoles).map(([name, permissions]) => ({
            id: name,
            name,
            builtin: true,
            permissions: permissions as Permissions,
        })),
        ...rows.map((r) => ({
            id: r.id,
            name: r.name,
            builtin: false,
            permissions: cleanPermissions(r.permissions),
        })),
    ];
    const roles = await Promise.all(
        all.map(async (r) => ({
            ...r,
            userCount: await holders(auth, r.name),
        }))
    );
    return roles;
}

export function createRole(
    db: AccessDb,
    who: Actor,
    input: { name: string; permissions: Permissions }
): ResultAsync<RoleOut, "forbidden" | "exists"> {
    if (!roleHasPermission(who.role, "role", "write")) {
        return errAsync("forbidden");
    }
    if (isBuiltinRole(input.name)) {
        return errAsync("exists");
    }
    const permissions = cleanPermissions(input.permissions);
    if (!within(permissions, permissionsFor(who.role))) {
        return errAsync("forbidden");
    }
    return new ResultAsync(insertRole(db, input.name, permissions));
}

async function insertRole(
    db: AccessDb,
    name: string,
    permissions: Permissions
): Promise<Result<RoleOut, "exists">> {
    let id: string | undefined;
    await write(db, async (tx) => {
        const rows = await tx
            .insert(firmRoles)
            .values({ name, permissions })
            .onConflictDoNothing()
            .returning({ id: firmRoles.id });
        id = rows[0]?.id;
    });
    if (!id) {
        return err("exists");
    }
    return ok({ id, name, builtin: false, permissions, userCount: 0 });
}

export function updateRole(
    db: AccessDb,
    auth: HasAdapter,
    who: Actor,
    id: string,
    input: { permissions: Permissions }
): ResultAsync<RoleOut, Denied> {
    return safeTry(async function* () {
        const { name } = yield* editable(db, who, id);
        const permissions = cleanPermissions(input.permissions);
        if (!within(permissions, permissionsFor(who.role))) {
            return err("forbidden" as const);
        }
        await write(db, (tx) =>
            tx
                .update(firmRoles)
                .set({ permissions })
                .where(eq(firmRoles.id, id))
        );
        return ok({
            id,
            name,
            builtin: false,
            permissions,
            userCount: await holders(auth, name),
        });
    });
}

/** Refuses while any User holds the Role. A racing set-role can still land on
 * a deleted Role; that User then has no Permissions until reassigned. */
export function deleteRole(
    db: AccessDb,
    auth: HasAdapter,
    who: Actor,
    id: string
): ResultAsync<void, Denied | "role_in_use"> {
    return safeTry(async function* () {
        const { name } = yield* editable(db, who, id);
        if ((await holders(auth, name)) > 0) {
            return err("role_in_use" as const);
        }
        await write(db, (tx) =>
            tx.delete(firmRoles).where(eq(firmRoles.id, id))
        );
        return ok();
    });
}
