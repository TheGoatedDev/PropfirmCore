import { isBuiltinRole, within } from "@propfirmcore/access";
import type { Actor } from "@propfirmcore/access/server";
import {
    customRoleNames,
    permissionsFor,
    roleHasPermission,
} from "@propfirmcore/access/server";
import type {
    KycError,
    KycProvider,
    KycStatus,
} from "@propfirmcore/contracts/kyc";
import type { Result } from "neverthrow";
import { err, ok } from "neverthrow";
import { kycDashboardUrl } from "@/modules/kyc/infrastructure/kyc-dashboard.ts";

export interface UserRow {
    banned: boolean;
    createdAt: Date;
    email: string;
    id: string;
    kycLastError: KycError | null;
    kycProvider: string | null;
    kycProviderRef: string | null;
    kycStatus: KycStatus;
    name: string;
    role: string;
}

export type ListScope = "all" | "none";

export function userOut(row: UserRow) {
    return {
        id: row.id,
        email: row.email,
        name: row.name,
        role: row.role,
        banned: row.banned,
        createdAt: row.createdAt.toISOString(),
        kycStatus: row.kycStatus,
        kycLastError: row.kycLastError,
        kycProvider: row.kycProvider as KycProvider | null,
        kycProviderRef: row.kycProviderRef,
        kycDashboardUrl: kycDashboardUrl(row.kycProvider, row.kycProviderRef),
    };
}

export function listScope(who: Actor): ListScope {
    return roleHasPermission(who.role, "user", "list") ? "all" : "none";
}

function knownRole(role: string): boolean {
    return isBuiltinRole(role) || customRoleNames().includes(role);
}

/** The Role's Permissions are all held by the actor. Peers pass. */
function reaches(who: Actor, role: string): boolean {
    return within(permissionsFor(role), permissionsFor(who.role));
}

export function createPlan(
    who: Actor,
    input: { role: string }
): Result<void, "forbidden" | "unknown_role"> {
    if (!roleHasPermission(who.role, "user", "create")) {
        return err("forbidden");
    }
    if (!knownRole(input.role)) {
        return err("unknown_role");
    }
    if (!reaches(who, input.role)) {
        return err("forbidden");
    }
    return ok();
}

export function banPlan(
    who: Actor,
    target: UserRow | undefined
): Result<void, "forbidden" | "not_found"> {
    if (!roleHasPermission(who.role, "user", "ban")) {
        return err("forbidden");
    }
    if (!target) {
        return err("not_found");
    }
    if (who.id === target.id) {
        return err("forbidden");
    }
    if (!reaches(who, target.role)) {
        return err("forbidden");
    }
    return ok();
}

export function setRolePlan(
    who: Actor,
    target: UserRow | undefined,
    role: string
): Result<void, "forbidden" | "not_found" | "unknown_role"> {
    if (!roleHasPermission(who.role, "user", "set-role")) {
        return err("forbidden");
    }
    if (!target) {
        return err("not_found");
    }
    if (who.id === target.id) {
        return err("forbidden");
    }
    if (!knownRole(role)) {
        return err("unknown_role");
    }
    if (!(reaches(who, target.role) && reaches(who, role))) {
        return err("forbidden");
    }
    return ok();
}
