import { createDestinationBodySchema } from "@propfirmcore/contracts/payouts";
import { z } from "zod";

export const destinationFormats = ["iban", "ach", "sortCode", "evm"] as const;
export type DestinationFormat = (typeof destinationFormats)[number];

export const formatLabels: Record<
    DestinationFormat,
    { label: string; description: string }
> = {
    iban: {
        label: "Bank (IBAN)",
        description: "Europe, UK and most countries outside the US.",
    },
    ach: {
        label: "US bank (ACH)",
        description: "Routing and account number, in USD.",
    },
    sortCode: {
        label: "UK bank",
        description: "Sort code and account number, in GBP.",
    },
    evm: {
        label: "USDC wallet",
        description: "An address on the firm's chain. Check the network first.",
    },
};

/** Every field the form can show; only the chosen format's are sent. */
export const emptyDestination = {
    format: "iban" as DestinationFormat,
    holderName: "",
    currency: "EUR",
    iban: "",
    routingNumber: "",
    accountNumber: "",
    accountType: "checking" as "checking" | "savings",
    sortCode: "",
    address: "",
};

export type DestinationFormValues = typeof emptyDestination;

/** The API body for the chosen format. Field names match, so errors land on the right input. */
export function toBody(v: DestinationFormValues): unknown {
    switch (v.format) {
        case "iban":
            return {
                kind: "bank",
                format: "iban",
                holderName: v.holderName,
                currency: v.currency,
                iban: v.iban,
            };
        case "ach":
            return {
                kind: "bank",
                format: "ach",
                holderName: v.holderName,
                currency: "USD",
                routingNumber: v.routingNumber,
                accountNumber: v.accountNumber,
                accountType: v.accountType,
            };
        case "sortCode":
            return {
                kind: "bank",
                format: "sortCode",
                holderName: v.holderName,
                currency: "GBP",
                sortCode: v.sortCode,
                accountNumber: v.accountNumber,
            };
        case "evm":
            return {
                kind: "crypto",
                format: "evm",
                holderName: v.holderName,
                address: v.address,
            };
        default:
            return v.format satisfies never;
    }
}

/** Checks the form with the API's own rules; errors keep the form's field names. */
export const destinationFormSchema = z
    .custom<DestinationFormValues>()
    .superRefine((v, ctx) => {
        const r = createDestinationBodySchema.safeParse(toBody(v));
        for (const issue of r.error?.issues ?? []) {
            ctx.addIssue({
                code: "custom",
                message: issue.message,
                path: issue.path,
            });
        }
    });

/** The API body, once the form is valid. */
export function bodyOf(v: DestinationFormValues) {
    return createDestinationBodySchema.parse(toBody(v));
}
