import { describe, expect, it } from "vitest";
import {
    bodyOf,
    destinationFormSchema,
    emptyDestination,
} from "./destination-form.ts";

describe("destinationFormSchema", () => {
    it("sends only the chosen format's fields", () => {
        const out = bodyOf({
            ...emptyDestination,
            holderName: "Ann Lee",
            iban: "DE89 3704 0044 0532 0130 00",
            address: "ignored",
        });
        expect(out).toEqual({
            kind: "bank",
            format: "iban",
            holderName: "Ann Lee",
            currency: "EUR",
            iban: "DE89370400440532013000",
        });
    });

    it("puts a bad routing number's error on that field", () => {
        const r = destinationFormSchema.safeParse({
            ...emptyDestination,
            format: "ach",
            holderName: "Ann Lee",
            routingNumber: "123456789",
            accountNumber: "12345678",
        });
        expect(r.success).toBe(false);
        expect(r.error?.issues.map((i) => i.path.join("."))).toEqual([
            "routingNumber",
        ]);
    });
});
