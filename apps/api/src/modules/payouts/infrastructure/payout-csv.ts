import { minorDigits } from "@propfirmcore/contracts/shared";

export interface PayoutCsvRow {
    amount: number;
    createdAt: Date;
    currency: string;
    email: string;
    id: string;
    name: string;
    tradingAccountId: string;
}

const header = [
    "payout_id",
    "trader_name",
    "trader_email",
    "trading_account_id",
    "amount",
    "currency",
    "requested_at",
];

const formulaStart = /^[=+\-@\t\r]/u;
const needsQuotes = /[",\r\n]/u;

/** Quotes a field per RFC 4180 and defuses spreadsheet formulas in trader text. */
function field(value: string): string {
    const safe = formulaStart.test(value) ? `'${value}` : value;
    return needsQuotes.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** Approved payouts as a CSV for the firm's bank batch. Amounts in major units. */
export function payoutsCsv(rows: PayoutCsvRow[]): string {
    const lines = rows.map((r) =>
        [
            r.id,
            r.name,
            r.email,
            r.tradingAccountId,
            r.amount.toFixed(minorDigits(r.currency)),
            r.currency.toUpperCase(),
            r.createdAt.toISOString(),
        ]
            .map(field)
            .join(",")
    );
    return `${[header.join(","), ...lines].join("\r\n")}\r\n`;
}
