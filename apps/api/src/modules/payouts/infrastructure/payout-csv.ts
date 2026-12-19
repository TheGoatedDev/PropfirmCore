import type { DestinationDetails } from "@propfirmcore/contracts/payouts";
import { minorDigits } from "@propfirmcore/contracts/shared";

export interface PayoutCsvRow {
    amount: number;
    createdAt: Date;
    currency: string;
    /** Decrypted destination copy; null when the trader gave none. */
    destination: DestinationDetails | null;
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
    "destination_type",
    "holder_name",
    "iban",
    "routing_number",
    "account_number",
    "account_type",
    "sort_code",
    "account_currency",
    "wallet_address",
];

const formulaStart = /^[=+\-@\t\r]/u;
const needsQuotes = /[",\r\n]/u;

/** Quotes a field per RFC 4180 and defuses spreadsheet formulas in trader text. */
function field(value: string): string {
    const safe = formulaStart.test(value) ? `'${value}` : value;
    return needsQuotes.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** The destination columns, blank where a format has no such field. */
function destinationCells(d: DestinationDetails | null): string[] {
    const cells = {
        type: "",
        holder: "",
        iban: "",
        routing: "",
        account: "",
        accountType: "",
        sortCode: "",
        currency: "",
        wallet: "",
    };
    if (d) {
        cells.type = d.format;
        cells.holder = d.holderName;
        if (d.format === "iban") {
            cells.iban = d.iban;
            cells.currency = d.currency;
        } else if (d.format === "ach") {
            cells.routing = d.routingNumber;
            cells.account = d.accountNumber;
            cells.accountType = d.accountType;
            cells.currency = d.currency;
        } else if (d.format === "sortCode") {
            cells.sortCode = d.sortCode;
            cells.account = d.accountNumber;
            cells.currency = d.currency;
        } else {
            cells.wallet = d.address;
        }
    }
    return Object.values(cells);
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
            ...destinationCells(r.destination),
        ]
            .map(field)
            .join(",")
    );
    return `${[header.join(","), ...lines].join("\r\n")}\r\n`;
}
