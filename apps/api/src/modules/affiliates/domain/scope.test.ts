import type { Actor } from "@propfirmcore/access/server";
import { setRoles } from "@propfirmcore/access/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { staffActPlan } from "./scope.ts";

const admin: Actor = { id: "a1", role: "admin" };
const finance: Actor = { id: "f1", role: "finance" };

beforeEach(() => {
    setRoles(new Map([["finance", { affiliate: ["list", "pay"] }]]));
});

afterEach(() => setRoles(new Map()));

describe("staffActPlan", () => {
    it("lets an admin act on a trader's affiliate", () => {
        expect(
            staffActPlan(admin, "pay", { userId: "t1", role: "trader" }).isOk()
        ).toBe(true);
    });

    it("needs the action's Permission", () => {
        expect(
            staffActPlan(finance, "adjust", { userId: "t1", role: "trader" })
        ).toEqual(expect.objectContaining({ error: "forbidden" }));
        expect(
            staffActPlan(finance, "pay", {
                userId: "t1",
                role: "trader",
            }).isOk()
        ).toBe(true);
    });

    it("refuses acting on yourself or a wider Role", () => {
        expect(
            staffActPlan(admin, "pay", { userId: "a1", role: "admin" })
        ).toEqual(expect.objectContaining({ error: "forbidden" }));
        expect(
            staffActPlan(finance, "pay", { userId: "a2", role: "admin" })
        ).toEqual(expect.objectContaining({ error: "forbidden" }));
    });

    it("says not_found for no Affiliate", () => {
        expect(staffActPlan(admin, "pay", undefined)).toEqual(
            expect.objectContaining({ error: "not_found" })
        );
    });
});
