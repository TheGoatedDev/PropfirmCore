import { hasPermission } from "@propfirmcore/access";
import type { Actor } from "@propfirmcore/access/server";
import { permissionsFor, setRoles } from "@propfirmcore/access/server";
import type { Permissions, Resource } from "@propfirmcore/contracts/roles";
import { catalog, resources } from "@propfirmcore/contracts/roles";
import fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
import { banPlan, createPlan, setRolePlan } from "./scope.ts";

afterEach(() => setRoles(new Map()));

// Any subset of the catalog, as a custom Role grants it.
const perms: fc.Arbitrary<Permissions> = fc
    .tuple(...resources.map((r) => fc.subarray([...catalog[r]])))
    .map(
        (parts) =>
            Object.fromEntries(
                resources
                    .map((r, i) => [r, parts[i]] as const)
                    .filter(([, a]) => a.length)
            ) as Permissions
    );

const customNames = ["r1", "r2", "r3"];
const roleName = fc.constantFrom("admin", "trader", ...customNames);
const world = fc.tuple(perms, perms, perms);

function install([a, b, c]: [Permissions, Permissions, Permissions]) {
    setRoles(
        new Map([
            ["r1", a],
            ["r2", b],
            ["r3", c],
        ])
    );
}

/** Every Permission of `role` is one `actor` holds. */
function heldBy(role: string, actor: Actor) {
    const mine = permissionsFor(actor.role);
    const theirs = permissionsFor(role);
    return resources.every((r: Resource) =>
        ((theirs[r] ?? []) as string[]).every((a) =>
            hasPermission(mine, r, a as never)
        )
    );
}

const row = (id: string, role: string) => ({
    id,
    email: `${id}@x.com`,
    name: id,
    role,
    banned: false,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    kycStatus: "none" as const,
    kycLastError: null,
    kycProvider: null,
    kycProviderRef: null,
});

describe("no privilege escalation", () => {
    it("create grants only a Role the actor holds all of", () => {
        expect(() =>
            fc.assert(
                fc.property(world, roleName, roleName, (w, mine, target) => {
                    install(w);
                    const who = { id: "a", role: mine };
                    return (
                        createPlan(who, { role: target }).isErr() ||
                        heldBy(target, who)
                    );
                })
            )
        ).not.toThrow();
    });

    it("set-role moves only between Roles within the actor's, never on self", () => {
        expect(() =>
            fc.assert(
                fc.property(
                    world,
                    roleName,
                    roleName,
                    roleName,
                    fc.boolean(),
                    (w, mine, from, to, self) => {
                        install(w);
                        const who = { id: "a", role: mine };
                        const target = row(self ? "a" : "b", from);
                        return (
                            setRolePlan(who, target, to).isErr() ||
                            (!self && heldBy(from, who) && heldBy(to, who))
                        );
                    }
                )
            )
        ).not.toThrow();
    });

    it("ban reaches only Users within the actor's Role, never self", () => {
        expect(() =>
            fc.assert(
                fc.property(
                    world,
                    roleName,
                    roleName,
                    fc.boolean(),
                    (w, mine, theirs, self) => {
                        install(w);
                        const who = { id: "a", role: mine };
                        return (
                            banPlan(
                                who,
                                row(self ? "a" : "b", theirs)
                            ).isErr() ||
                            (!self && heldBy(theirs, who))
                        );
                    }
                )
            )
        ).not.toThrow();
    });
});
