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

describe("422 errors[]", () => {
    it("names the field from the table", () => {
        expect(toProblem("unknown_role").errors).toEqual([
            { path: "role", message: "No Role has this name." },
        ]);
        expect(toProblem("amount_too_high").errors?.[0]?.path).toBe("amount");
    });

    it("takes errors for this occurrence", () => {
        const errors = [{ path: "brokers", message: "unknown id: broker x" }];
        expect(
            toProblem({ code: "unknown_id", detail: "unknown id", errors })
                .errors,
        ).toEqual(errors);
    });

    it("leaves errors off non-validation codes", () => {
        expect(toProblem("not_found").errors).toBeUndefined();
    });
});
