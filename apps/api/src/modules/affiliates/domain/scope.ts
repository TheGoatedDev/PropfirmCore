import { within } from "@propfirmcore/access";
import type { Actor } from "@propfirmcore/access/server";
import { permissionsFor, roleHasPermission } from "@propfirmcore/access/server";
import type { Result } from "neverthrow";
import { err, ok } from "neverthrow";

/**
 * Staff act on another Affiliate only, and only one whose Role is within
 * their own (CONTEXT.md, Staff).
 */
export function staffActPlan(
    who: Actor,
    action: "adjust" | "pay" | "disable",
    target: { userId: string; role: string } | undefined
): Result<void, "forbidden" | "not_found"> {
    if (!roleHasPermission(who.role, "affiliate", action)) {
        return err("forbidden");
    }
    if (!target) {
        return err("not_found");
    }
    if (
        who.id === target.userId ||
        !within(permissionsFor(target.role), permissionsFor(who.role))
    ) {
        return err("forbidden");
    }
    return ok();
}
