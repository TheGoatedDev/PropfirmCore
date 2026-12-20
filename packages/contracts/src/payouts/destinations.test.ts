import { describe, expect, it } from "vitest";
import {
    createDestinationBodySchema,
    isAbaRouting,
    isChecksumAddress,
    isIban,
    maskDestination,
} from "./destinations.ts";

describe("isIban", () => {
    it.each([
        "GB82WEST12345698765432",
        "DE89 3704 0044 0532 0130 00",
        "de89370400440532013000",
    ])("accepts %s", (v) => expect(isIban(v)).toBe(true));
    it.each(["GB82WEST12345698765433", "GB82", "XX00ABCDEFGHIJKLMNO!"])(
        "refuses %s",
        (v) => expect(isIban(v)).toBe(false)
    );
});

describe("isAbaRouting", () => {
    it("accepts valid routing numbers", () => {
        expect(isAbaRouting("021000021")).toBe(true);
        expect(isAbaRouting("011000015")).toBe(true);
    });
    it("refuses a bad checksum or length", () => {
        expect(isAbaRouting("021000022")).toBe(false);
        expect(isAbaRouting("12345678")).toBe(false);
    });
});

describe("isChecksumAddress", () => {
    it.each([
        "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed",
        "0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359",
    ])("accepts EIP-55 %s", (v) => expect(isChecksumAddress(v)).toBe(true));
    it("refuses a flipped case", () => {
        expect(
            isChecksumAddress("0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAeD")
        ).toBe(false);
    });
    it("refuses an address with no checksum", () => {
        expect(
            isChecksumAddress("0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed")
        ).toBe(false);
    });
});

describe("createDestinationBodySchema", () => {
    it("compacts an IBAN and masks it", () => {
        const d = createDestinationBodySchema.parse({
            kind: "bank",
            format: "iban",
            holderName: "Ann Lee",
            currency: "EUR",
            iban: "de89 3704 0044 0532 0130 00",
        });
        expect(d).toMatchObject({ iban: "DE89370400440532013000" });
        expect(maskDestination(d)).toBe("IBAN •• 3000");
    });
    it("masks an EVM address", () => {
        const d = createDestinationBodySchema.parse({
            kind: "crypto",
            format: "evm",
            holderName: "Ann Lee",
            address: "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed",
        });
        expect(maskDestination(d)).toBe("0x5a…eAed");
    });
    it("asks for the name in words, not Zod's default", () => {
        const r = createDestinationBodySchema.safeParse({
            kind: "bank",
            format: "iban",
            holderName: " ",
            currency: "EUR",
            iban: "DE89370400440532013000",
        });
        expect(r.error?.issues[0]?.message).toBe("Enter your full name");
    });
    it("refuses an ACH account in EUR", () => {
        expect(
            createDestinationBodySchema.safeParse({
                kind: "bank",
                format: "ach",
                holderName: "Ann Lee",
                currency: "EUR",
                routingNumber: "021000021",
                accountNumber: "12345678",
                accountType: "checking",
            }).success
        ).toBe(false);
    });
});
