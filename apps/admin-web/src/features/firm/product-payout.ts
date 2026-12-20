import type { ProductWrite } from "@propfirmcore/contracts/firm";

export const defaultPayout = {
    split: 0.8,
    mode: "debitOnApprove",
} as const satisfies NonNullable<ProductWrite["payout"]>;

interface WithPayout {
    affiliate?: { rate?: number };
    payout?: { split?: number; mode?: string };
    phases: readonly { kind: string }[];
}

/**
 * A payout spec belongs to products with a funded phase, and only to them
 * (config rejects both mismatches). The form keeps one around while phases
 * are edited; this settles it for saving. Works on form input and output.
 */
export function productForSave<T extends WithPayout>(p: T): T {
    const funded = p.phases.some((ph) => ph.kind === "funded");
    // An empty rate field means the firm default: no override.
    const { affiliate, ...base } = p;
    const out = (
        Number.isFinite(affiliate?.rate) ? { ...base, affiliate } : base
    ) as T;
    if (funded) {
        return { ...out, payout: out.payout ?? { ...defaultPayout } };
    }
    const { payout: _, ...rest } = out;
    return rest as T;
}
