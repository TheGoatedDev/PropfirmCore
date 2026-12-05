import { err, ok } from "neverthrow";
import { describe, expect, it } from "vitest";
import { orProblem, toProblem } from "./errors.ts";
import { httpDesc } from "./http.ts";

describe("toProblem", () => {
    it("maps a code to its status and default detail", () => {
        expect(toProblem("last_admin")).toMatchObject({
            status: 409,
            code: "last_admin",
            detail: httpDesc.lastAdmin,
        });
        expect(toProblem("bridge_failed").status).toBe(502);
        expect(toProblem("not_found").detail).toBeUndefined();
    });

    it("takes a detail for this occurrence", () => {
        expect(
            toProblem({ code: "in_use", detail: "in use: 50k" }),
        ).toMatchObject({ status: 409, code: "in_use", detail: "in use: 50k" });
    });
});

describe("orProblem", () => {
    it("unwraps Ok and throws Err as a Problem", () => {
        expect(orProblem(ok(1))).toBe(1);
        expect(() => orProblem(err("kyc_required"))).toThrow(
            expect.objectContaining({ status: 403, code: "kyc_required" }),
        );
    });
});
