import { asFunction } from "awilix";
import { makeTradingAccounts } from "./trading-accounts.service.ts";

export { getById } from "./trading-accounts.queries.ts";
export { mountTradingAccounts } from "./trading-accounts.routes.ts";

export const tradingAccountsModule = {
    tradingAccounts: asFunction(makeTradingAccounts).scoped(),
};
