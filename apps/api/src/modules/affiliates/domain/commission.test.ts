import { describe, expect, it } from "vitest";
import {
    commissionAmount,
    commissionMove,
    inCommissionWindow,
} from "./commission.ts";

const accrued = { status: "accrued" as const, paid: false };
const paid = { status: "accrued" as const, paid: true };
const held = { status: "held" as const, paid: false };

describe("commissionMove", () => {
    it("accrues once when the payment is paid", () => {
        expect(commissionMove("pending", "paid", null).accrue).toBe(true);
        expect(commissionMove("pending", "paid", accrued).accrue).toBe(false);
    });

    it("holds an unpaid Commission while disputed, and releases it if won", () => {
        expect(commissionMove("paid", "disputed", accrued).status).toBe("held");
        expect(commissionMove("disputed", "paid", held).status).toBe("accrued");
    });

    it("leaves a paid Commission alone on a dispute", () => {
        expect(commissionMove("paid", "disputed", paid)).toEqual({
            accrue: false,
            clawback: false,
        });
    });

    it("reverses on refund or charge-back, and claws back a paid one", () => {
        expect(commissionMove("paid", "refunded", accrued)).toEqual({
            accrue: false,
            status: "reversed",
            clawback: false,
        });
        expect(commissionMove("disputed", "charged_back", held).status).toBe(
            "reversed"
        );
        expect(commissionMove("paid", "refunded", paid).clawback).toBe(true);
        expect(
            commissionMove("paid", "refunded", {
                status: "reversed",
                paid: true,
            }).clawback
        ).toBe(false);
    });

    it("does nothing without a Commission", () => {
        expect(commissionMove("paid", "refunded", null)).toEqual({
            accrue: false,
            clawback: false,
        });
    });
});

describe("inCommissionWindow", () => {
    const at = new Date("2026-01-31T00:00:00Z");
    it("ends the window months after sign-up", () => {
        expect(
            inCommissionWindow(at, new Date("2026-02-27T00:00:00Z"), 1)
        ).toBe(true);
        expect(
            inCommissionWindow(at, new Date("2026-02-28T00:00:00Z"), 1)
        ).toBe(false);
    });
});

describe("commissionAmount", () => {
    it("rounds to the minor unit", () => {
        expect(commissionAmount(99, 0.1, "USD")).toBe(9.9);
        expect(commissionAmount(33.33, 0.15, "USD")).toBe(5);
        expect(commissionAmount(1000, 0.125, "JPY")).toBe(125);
    });
});
