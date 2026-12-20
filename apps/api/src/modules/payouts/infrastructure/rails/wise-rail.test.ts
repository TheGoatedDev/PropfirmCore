import { describe, expect, it } from "vitest";
import { recipientBody, transactionIdOf, wiseOutcome } from "./wise-rail.ts";

const uuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

describe("wiseOutcome", () => {
    it.each([
        ["outgoing_payment_sent", "sent"],
        ["cancelled", "failed"],
        ["funds_refunded", "failed"],
        ["charged_back", "failed"],
        ["bounced_back", "pending"],
        ["processing", "pending"],
        ["incoming_payment_waiting", "pending"],
        ["unknown", "pending"],
    ])("%s is %s", (state, outcome) => {
        expect(wiseOutcome(state)).toBe(outcome);
    });
});

describe("transactionIdOf", () => {
    it("is a v4-shaped UUID, stable per key, distinct per attempt", () => {
        const a = transactionIdOf("p1:1");
        expect(a).toMatch(uuid);
        expect(transactionIdOf("p1:1")).toBe(a);
        expect(transactionIdOf("p1:2")).not.toBe(a);
    });
});

describe("recipientBody", () => {
    it("maps IBAN and sort code; refuses ACH and wallets", () => {
        expect(
            recipientBody(
                {
                    kind: "bank",
                    format: "iban",
                    holderName: "Ann Lee",
                    currency: "EUR",
                    iban: "DE89370400440532013000",
                },
                "42"
            )
        ).toMatchObject({
            profile: 42,
            currency: "EUR",
            type: "iban",
            accountHolderName: "Ann Lee",
            details: { iban: "DE89370400440532013000" },
        });
        expect(
            recipientBody(
                {
                    kind: "bank",
                    format: "sortCode",
                    holderName: "Ann Lee",
                    currency: "GBP",
                    sortCode: "040004",
                    accountNumber: "12345678",
                },
                "42"
            )
        ).toMatchObject({ type: "sort_code", currency: "GBP" });
        expect(
            typeof recipientBody(
                {
                    kind: "bank",
                    format: "ach",
                    holderName: "Ann Lee",
                    currency: "USD",
                    routingNumber: "011000015",
                    accountNumber: "1234",
                    accountType: "checking",
                },
                "42"
            )
        ).toBe("string");
    });
});
