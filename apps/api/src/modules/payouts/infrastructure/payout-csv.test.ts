import { describe, expect, it } from "vitest";
import { payoutsCsv } from "./payout-csv.ts";

const row = {
    id: "p1",
    name: "Ann",
    email: "ann@example.com",
    tradingAccountId: "ta1",
    amount: 2400,
    currency: "usd",
    createdAt: new Date("2026-01-16T16:00:00.000Z"),
    destination: null,
};

const blanks = ",,,,,,,,,";

describe("payoutsCsv", () => {
    it("writes a header and one CRLF line per payout, amount in major units", () => {
        expect(payoutsCsv([row])).toBe(
            "payout_id,trader_name,trader_email,trading_account_id,amount,currency,requested_at,destination_type,holder_name,iban,routing_number,account_number,account_type,sort_code,account_currency,wallet_address\r\n" +
                `p1,Ann,ann@example.com,ta1,2400.00,USD,2026-01-16T16:00:00.000Z${blanks}\r\n`
        );
    });

    it("uses the currency's minor digits", () => {
        expect(payoutsCsv([{ ...row, currency: "JPY" }])).toContain(
            ",2400,JPY,"
        );
    });

    it("quotes commas and quotes, and defuses formulas", () => {
        const csv = payoutsCsv([
            { ...row, name: 'Smith, "Al"' },
            { ...row, name: "=HYPERLINK(1)" },
        ]);
        expect(csv).toContain(',"Smith, ""Al""",');
        expect(csv).toContain(",'=HYPERLINK(1),");
    });

    it("writes each format's own columns", () => {
        const csv = payoutsCsv([
            {
                ...row,
                destination: {
                    kind: "bank",
                    format: "iban",
                    holderName: "Ann Lee",
                    currency: "EUR",
                    iban: "DE89370400440532013000",
                },
            },
            {
                ...row,
                destination: {
                    kind: "crypto",
                    format: "evm",
                    holderName: "Ann Lee",
                    address: "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed",
                },
            },
        ]);
        const [, iban, evm] = csv.split("\r\n");
        expect(
            iban?.endsWith(",iban,Ann Lee,DE89370400440532013000,,,,,EUR,")
        ).toBe(true);
        expect(
            evm?.endsWith(
                ",evm,Ann Lee,,,,,,,0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed"
            )
        ).toBe(true);
    });

    it("is only a header when nothing is approved", () => {
        expect(payoutsCsv([]).split("\r\n")).toHaveLength(2);
    });
});
