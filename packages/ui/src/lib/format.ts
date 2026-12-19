import { isValid, parseISO } from "date-fns";

const locale = "en-US";

const amount = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
});

const percent = new Intl.NumberFormat(locale, {
    style: "percent",
    maximumFractionDigits: 2,
});

// Sim and cash amounts. No currency symbol: the trader API does not expose
// the firm currency, and Sim is not cash.
export function formatAmount(n: number): string {
    return amount.format(n);
}

// Rule fractions are 0–1 of start balance (ADR 0009).
export function formatPercent(fraction: number): string {
    return percent.format(fraction);
}

const dateTimeMedWithSeconds: Intl.DateTimeFormatOptions = {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
};

export function formatDateTime(iso: string, zone?: string): string {
    const dt = parseISO(iso);
    if (!isValid(dt)) {
        return iso;
    }
    try {
        // formatToParts keeps ICU's narrow no-break space before AM/PM.
        return new Intl.DateTimeFormat(locale, {
            ...dateTimeMedWithSeconds,
            timeZone: zone,
        })
            .formatToParts(dt)
            .map((part) => part.value)
            .join("");
    } catch {
        // An unknown time zone.
        return iso;
    }
}

const acronyms: Record<string, string> = { kyc: "KYC" };
const CAMEL_BOUNDARY = /(?<lower>[a-z0-9])(?<upper>[A-Z])/gu;
const WORD_SEPARATORS = /[\s_-]+/u;

// Display label for an enum value. The stored value stays as the API sends it.
export function formatEnum(value: string): string {
    const words = value
        .replace(CAMEL_BOUNDARY, "$<lower> $<upper>")
        .split(WORD_SEPARATORS)
        .filter(Boolean)
        .map((w) => acronyms[w.toLowerCase()] ?? w.toLowerCase());
    const [first = "", ...rest] = words;
    return [first.charAt(0).toUpperCase() + first.slice(1), ...rest].join(" ");
}
