import {
    type Action,
    catalog,
    type Permissions,
    type Resource,
    resources,
} from "@propfirmcore/contracts/roles";

export {
    type Action,
    catalog,
    type Permissions,
    permissionsSchema,
    type Resource,
    resources,
    roleNameSchema,
} from "@propfirmcore/contracts/roles";

/**
 * Keep only catalog Permissions, deduped, in catalog order. Stored Roles may
 * name actions a later release removed.
 */
export function cleanPermissions(raw: unknown): Permissions {
    const out: Record<string, string[]> = {};
    if (!raw || typeof raw !== "object") return out;
    for (const r of resources) {
        const actions = (raw as Record<string, unknown>)[r];
        if (!Array.isArray(actions)) continue;
        const kept = catalog[r].filter((a) => actions.includes(a));
        if (kept.length) out[r] = kept;
    }
    return out as Permissions;
}

export const builtinRoles = {
    trader: {},
    admin: catalog,
} as const satisfies Record<string, Permissions>;

export type BuiltinRole = keyof typeof builtinRoles;

export function isBuiltinRole(name: string): name is BuiltinRole {
    return Object.hasOwn(builtinRoles, name);
}

export function hasPermission<R extends Resource>(
    perms: Permissions,
    resource: R,
    action: Action<R>,
): boolean {
    const actions = perms[resource] as readonly string[] | undefined;
    return actions?.includes(action) ?? false;
}

/** True when every Permission in `perms` is also in `holder`. */
export function within(perms: Permissions, holder: Permissions): boolean {
    return resources.every((r) =>
        (perms[r] ?? []).every((a) => hasPermission(holder, r, a)),
    );
}

export function isStaff(perms: Permissions): boolean {
    return resources.some((r) => (perms[r]?.length ?? 0) > 0);
}

export function permissionsOf(
    role: string,
    custom: ReadonlyMap<string, Permissions>,
): Permissions {
    if (isBuiltinRole(role)) return builtinRoles[role];
    return custom.get(role) ?? {};
}
