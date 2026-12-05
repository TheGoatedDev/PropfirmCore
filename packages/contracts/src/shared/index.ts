import { z } from "zod";

/** `{id}` path parameter. */
export const idParamSchema = z.object({ id: z.string().min(1) });

/** `?limit&cursor` for cursor-paginated lists. */
export const cursorQuerySchema = z.object({
    limit: z.coerce.number().int().min(1).max(200).default(50),
    cursor: z.string().min(1).optional(),
});

/** A cursor-paginated list: follow `nextCursor` until it is null. */
export function cursorPageSchema<T extends z.ZodType>(item: T) {
    return z.object({
        data: z.array(item),
        nextCursor: z.string().nullable(),
    });
}

/** An offset-paginated admin table that jumps to a page. */
export function offsetPageSchema<T extends z.ZodType>(item: T) {
    return z.object({
        data: z.array(item),
        total: z.number().int(),
    });
}

/** `?sort=field` or `?sort=-field` (descending) over the given fields. */
export function sortSchema<const F extends string>(fields: readonly F[]) {
    return z.enum(fields.flatMap((f) => [f, `-${f}`]) as [F | `-${F}`]);
}

/** `?limit&cursor&sort` for lists ordered by creation time. */
export const createdAtListQuerySchema = cursorQuerySchema.extend({
    sort: sortSchema(["createdAt"]).default("createdAt"),
});

export type CursorPage<T> = { data: T[]; nextCursor: string | null };

/** ISO 4217 code on the wire, upper case: `USD`. */
export const currencyCodeSchema = z
    .string()
    .regex(/^[A-Z]{3}$/)
    .describe("ISO 4217 currency code.");

/** Money on the wire: integer minor units of `currency` (cents for USD). */
export const minorUnitsSchema = z
    .number()
    .int()
    .describe("Integer minor units of the currency, such as cents.");

/** Digits after the decimal point for an ISO 4217 currency (2 for USD). */
export function minorDigits(currency: string): number {
    return (
        new Intl.NumberFormat("en", {
            style: "currency",
            currency: currency.toUpperCase(),
        }).resolvedOptions().maximumFractionDigits ?? 2
    );
}

/** Major units (12.34) to integer minor units (1234). */
export function toMinor(amount: number, currency: string): number {
    return Math.round(amount * 10 ** minorDigits(currency));
}

/** Integer minor units (1234) to major units (12.34). */
export function fromMinor(minor: number, currency: string): number {
    return minor / 10 ** minorDigits(currency);
}
