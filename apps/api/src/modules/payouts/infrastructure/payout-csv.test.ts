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
};

describe("payoutsCsv", () => {
    it("writes a header and one CRLF line per payout, amount in major units", () => {
        expect(payoutsCsv([row])).toBe(
            "payout_id,trader_name,trader_email,trading_account_id,amount,currency,requested_at\r\n" +
                "p1,Ann,ann@example.com,ta1,2400.00,USD,2026-01-16T16:00:00.000Z\r\n"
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

    it("is only a header when nothing is approved", () => {
        expect(payoutsCsv([]).split("\r\n")).toHaveLength(2);
    });
});
