import type { TradingAccount } from "@propfirmcore/contracts/trading-accounts";
import { applyPayout } from "@propfirmcore/domain";

export interface MockBook {
    account: TradingAccount;
    /** The firm currency the API sent; snapshots go back in its minor units. */
    currency?: string;
    frozen: boolean;
    /** webhook-ids already applied: Standard Webhooks retries reuse the id. */
    seen?: Set<string>;
    seq: number;
}

export type BridgeAction =
    | { action: "withdraw"; accountId: string; amount: number }
    | { action: "deposit"; accountId: string; amount: number }
    | { action: "freeze"; accountId: string }
    | { action: "unfreeze"; accountId: string }
    | { action: "provision"; accountId: string; balance: number }
    | { action: "closePosition"; accountId: string; positionId: string };

export function provisionBook(accountId: string, balance: number): MockBook {
    return {
        account: {
            id: accountId,
            userId: "broker",
            productId: "broker",
            phaseIndex: 0,
            status: "active",
            startBalance: balance,
            equity: balance,
            balance,
            peakEquity: balance,
            dailyStartEquity: balance,
            tradingDayKey: "",
            tradingDays: [],
            dailyPnls: [],
            ruleset: {
                profitTarget: 0,
                maxDrawdown: 1,
                dailyDrawdown: 1,
                minTradingDays: 0,
            },
            brokerId: "mock",
            brokerLogin: accountId,
            brokerPassword: "mock",
        },
        frozen: false,
        seq: 0,
    };
}

export function applyAction(book: MockBook, body: BridgeAction): void {
    switch (body.action) {
        case "freeze":
            book.frozen = true;
            return;
        case "unfreeze":
            book.frozen = false;
            return;
        case "withdraw":
            book.account = applyPayout(book.account, body.amount);
            return;
        case "deposit":
            book.account = applyPayout(book.account, -body.amount);
            return;
        case "provision":
            return;
        case "closePosition":
            return;
        default:
            return;
    }
}

export function nextExternalId(book: MockBook): string {
    book.seq += 1;
    return `${book.account.id}-${book.seq}`;
}

export function drift(book: MockBook): void {
    if (book.frozen) {
        return;
    }
    const d = (Math.random() - 0.45) * 10;
    book.account = {
        ...book.account,
        equity: book.account.equity + d,
        balance: book.account.balance + d,
    };
}
