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
    deposit: (
        account: TradingAccount,
        amount: number
    ) => Promise<TradingAccount>;
    freeze: (account: TradingAccount) => Promise<void>;
    provision: (
        account: TradingAccount,
        balance: number
    ) => Promise<Provisioned>;
    unfreeze: (account: TradingAccount) => Promise<void>;
    withdraw: (
        account: TradingAccount,
        amount: number
    ) => Promise<TradingAccount>;
}
