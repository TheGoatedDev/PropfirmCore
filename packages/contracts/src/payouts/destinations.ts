import { keccak_256 } from "@noble/hashes/sha3.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { z } from "zod";
import { currencyCodeSchema, minorUnitsSchema } from "#/shared/index.ts";

export const destinationKinds = ["bank", "crypto"] as const;
export const bankFormats = ["iban", "ach", "sortCode"] as const;
export const destinationStatuses = ["unconfirmed", "held", "usable"] as const;

const ibanShape = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/u;
const digits = (n: number) => new RegExp(`^\\d{${n}}$`, "u");
const achAccount = /^\d{4,17}$/u;
const evmShape = /^0x[0-9a-fA-F]{40}$/u;
const spaces = /[\s-]/gu;

/** Strips spaces and dashes and upper-cases, the way people paste bank numbers. */
export function compact(value: string): string {
    return value.replace(spaces, "").toUpperCase();
}

/** ISO 13616 mod-97 check. */
export function isIban(value: string): boolean {
    const v = compact(value);
    if (!ibanShape.test(v)) {
        return false;
    }
    const moved = v.slice(4) + v.slice(0, 4);
    let rest = 0;
    for (const ch of moved) {
        const n = ch >= "A" ? String(ch.charCodeAt(0) - 55) : ch;
        for (const d of n) {
            rest = (rest * 10 + Number(d)) % 97;
        }
    }
    return rest === 1;
}

/** ABA routing number: 9 digits, weights 3-7-1. */
export function isAbaRouting(value: string): boolean {
    if (!digits(9).test(value)) {
        return false;
    }
    const w = [3, 7, 1, 3, 7, 1, 3, 7, 1];
    const sum = [...value].reduce((s, d, i) => s + Number(d) * (w[i] ?? 0), 0);
    return sum % 10 === 0;
}

/** EIP-55 mixed-case checksum. All-lower or all-upper carries no checksum, so it is refused. */
export function isChecksumAddress(value: string): boolean {
    if (!evmShape.test(value)) {
        return false;
    }
    const hex = value.slice(2);
    if (hex === hex.toLowerCase() || hex === hex.toUpperCase()) {
        return false;
    }
    const hash = bytesToHex(keccak_256(utf8ToBytes(hex.toLowerCase())));
    return [...hex].every((ch, i) => {
        const up = Number.parseInt(hash[i] ?? "0", 16) >= 8;
        return (
            ch.toLowerCase() === ch.toUpperCase() ||
            (up ? ch === ch.toUpperCase() : ch === ch.toLowerCase())
        );
    });
}

const holderName = z
    .string()
    .trim()
    .min(2, "Enter your full name")
    .max(140, "Keep the name to 140 characters")
    .describe("Name on the account.");

const ibanSchema = z.object({
    kind: z.literal("bank"),
    format: z.literal("iban"),
    holderName,
    currency: currencyCodeSchema.describe("Currency of the account."),
    iban: z.string().transform(compact).refine(isIban, "Enter a valid IBAN"),
});

const achSchema = z.object({
    kind: z.literal("bank"),
    format: z.literal("ach"),
    holderName,
    currency: z.literal("USD"),
    routingNumber: z
        .string()
        .transform(compact)
        .refine(isAbaRouting, "Enter a valid 9-digit routing number"),
    accountNumber: z
        .string()
        .transform(compact)
        .refine((v) => achAccount.test(v), "Enter 4 to 17 digits"),
    accountType: z.enum(["checking", "savings"]),
});

const sortCodeSchema = z.object({
    kind: z.literal("bank"),
    format: z.literal("sortCode"),
    holderName,
    currency: z.literal("GBP"),
    sortCode: z
        .string()
        .transform(compact)
        .refine((v) => digits(6).test(v), "Enter a 6-digit sort code"),
    accountNumber: z
        .string()
        .transform(compact)
        .refine((v) => digits(8).test(v), "Enter an 8-digit account number"),
});

const cryptoSchema = z.object({
    kind: z.literal("crypto"),
    holderName,
    address: z
        .string()
        .trim()
        .refine(
            isChecksumAddress,
            "Paste the checksummed address (mixed case) from your wallet"
        ),
});

/** What the trader sends. The API keeps it encrypted and never sends it back. */
export const createDestinationBodySchema = z.discriminatedUnion("format", [
    ibanSchema,
    achSchema,
    sortCodeSchema,
    cryptoSchema.extend({ format: z.literal("evm") }),
]);

export type DestinationDetails = z.output<typeof createDestinationBodySchema>;

/** The masked label people see: "IBAN •• 1234", "0x12…abcd". */
export function maskDestination(d: DestinationDetails): string {
    switch (d.format) {
        case "iban":
            return `IBAN •• ${d.iban.slice(-4)}`;
        case "ach":
            return `ACH •• ${d.accountNumber.slice(-4)}`;
        case "sortCode":
            return `UK •• ${d.accountNumber.slice(-4)}`;
        case "evm":
            return `${d.address.slice(0, 4)}…${d.address.slice(-4)}`;
        default:
            return d satisfies never;
    }
}

export const destinationOutSchema = z.object({
    id: z.string().min(1),
    kind: z.enum(destinationKinds),
    format: z.enum([...bankFormats, "evm"]),
    holderName: z.string(),
    label: z.string().describe('Masked, such as "IBAN •• 1234".'),
    status: z.enum(destinationStatuses),
    usableAt: z.iso
        .datetime()
        .nullable()
        .describe("When a confirmed destination can take payouts."),
    createdAt: z.iso.datetime(),
});

export const destinationListSchema = z.object({
    data: z.array(destinationOutSchema),
});

export const confirmDestinationBodySchema = z.object({
    token: z.string().min(16).max(256),
});

export const destinationQuoteBodySchema = z.object({
    amount: minorUnitsSchema
        .positive()
        .describe("Integer minor units of the firm currency."),
});

export const destinationQuoteSchema = z.object({
    fee: minorUnitsSchema
        .nullable()
        .describe(
            "Rail fee in minor units of the firm currency; null when the rail charges none."
        ),
    received: minorUnitsSchema
        .nullable()
        .describe("What arrives, in minor units of `currency`."),
    currency: z.string().nullable(),
});

export type DestinationQuote = z.infer<typeof destinationQuoteSchema>;
export type DestinationKind = (typeof destinationKinds)[number];
export type DestinationStatus = (typeof destinationStatuses)[number];
export type DestinationOut = z.infer<typeof destinationOutSchema>;
