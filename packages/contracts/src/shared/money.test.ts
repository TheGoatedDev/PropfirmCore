import { describe, expect, it } from "vitest";
import { fromMinor, minorDigits, toMinor } from "./index.ts";

describe("money", () => {
    it("converts by the currency's minor digits", () => {
        expect(minorDigits("usd")).toBe(2);
        expect(minorDigits("JPY")).toBe(0);
        expect(toMinor(19.99, "usd")).toBe(1999);
        expect(toMinor(0.1 + 0.2, "USD")).toBe(30);
        expect(toMinor(500, "JPY")).toBe(500);
        expect(fromMinor(1999, "USD")).toBe(19.99);
    });
});
