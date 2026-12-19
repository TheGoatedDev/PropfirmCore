import { describe, expect, it } from "vitest";
import { codeToCheck, readReferral } from "./referral-cookie.ts";

describe("referral cookie", () => {
    it("reads the kept code among other cookies", () => {
        expect(readReferral("a=1; pfc_ref=ABCD1234; b=2")).toBe("ABCD1234");
        expect(readReferral("a=1")).toBeUndefined();
    });

    it("takes the first link only", () => {
        expect(codeToCheck("", "?ref=ABCD1234")).toBe("ABCD1234");
        expect(
            codeToCheck("pfc_ref=ABCD1234", "?ref=WXYZ5678")
        ).toBeUndefined();
    });

    it("ignores a page without ref", () => {
        expect(codeToCheck("", "?x=1")).toBeUndefined();
        expect(codeToCheck("", "?ref=")).toBeUndefined();
    });
});
