import type { TradingAccount } from "@propfirmcore/contracts/trading-accounts";

export interface Provisioned {
    login: string;
    password: string;
}

export interface Bridge {
    closePosition: (
        account: TradingAccount,
        positionId: string
    ) => Promise<void>;
    /** `operationId` is stable across retries of one business operation, so the Broker applies it once. */
    deposit: (
        account: TradingAccount,
        amount: number,
        operationId?: string
    ) => Promise<TradingAccount>;
    freeze: (account: TradingAccount) => Promise<void>;
    provision: (
        account: TradingAccount,
        balance: number
    ) => Promise<Provisioned>;
    unfreeze: (account: TradingAccount) => Promise<void>;
    /** `operationId` is stable across retries of one business operation, so the Broker applies it once. */
    withdraw: (
        account: TradingAccount,
        amount: number,
        operationId?: string
    ) => Promise<TradingAccount>;
}
