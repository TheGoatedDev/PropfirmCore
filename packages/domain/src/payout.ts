import type { Payout } from "@propfirmcore/contracts/payouts";
import type { TradingAccount } from "@propfirmcore/contracts/trading-accounts";

type Claim = Pick<Payout, "id" | "status" | "amount">;

/** Payouts claimed but not yet taken out of the book. */
export function held(status: Payout["status"]): boolean {
    return status === "pending" || status === "withdrawing";
}

/** Pending and withdrawing payouts: profit claimed but still in the book. */
export function reservedAmount(payouts: Claim[], exceptId?: string): number {
    let n = 0;
    for (const p of payouts) {
        if (held(p.status) && p.id !== exceptId) {
            n += p.amount;
        }
    }
    return n;
}

const withdrawnStatuses = new Set(["approved", "sending", "paid"]);

/** Approved, sending and paid payouts: already withdrawn from the book. */
export function withdrawnAmount(payouts: Claim[]): number {
    let n = 0;
    for (const p of payouts) {
        if (withdrawnStatuses.has(p.status)) {
            n += p.amount;
        }
    }
    return n;
}

/**
 * The trader's split of all profit made on the book, less what they have
 * withdrawn and what is pending. Withdrawn amounts are added back to equity
 * first, so the firm's share left in the book is never offered again.
 * `exceptId` leaves one pending payout out, for approving it.
 */
export function availablePayout(
    account: TradingAccount,
    split: number,
    payouts: Claim[],
    exceptId?: string
): number {
    const withdrawn = withdrawnAmount(payouts);
    const profit = account.equity - account.startBalance + withdrawn;
    return Math.max(
        0,
        profit * split - withdrawn - reservedAmount(payouts, exceptId)
    );
}

export function fillsFrozen(
    mode: string | undefined,
    payouts: Pick<Payout, "status">[]
): boolean {
    return (
        mode === "freezeUntilApproved" && payouts.some((p) => held(p.status))
    );
}

export function applyPayout(
    account: TradingAccount,
    amount: number
): TradingAccount {
    return {
        ...account,
        equity: account.equity - amount,
        balance: account.balance - amount,
        dailyStartEquity: account.dailyStartEquity - amount,
    };
}
