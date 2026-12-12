import { createFileRoute, stripSearchParams } from "@tanstack/react-router";
import {
    accountSearchDefaults,
    accountSearchSchema,
    TradingAccountsTable,
} from "@/features/trading-accounts/trading-accounts-table.tsx";
import { requires } from "@/hooks/use-access.ts";

export const Route = createFileRoute("/_app/trading-accounts/")({
    validateSearch: accountSearchSchema,
    search: { middlewares: [stripSearchParams(accountSearchDefaults)] },
    beforeLoad: requires("tradingAccount", "list"),
    component: TradingAccounts,
});

function TradingAccounts() {
    return (
        <section data-testid="accounts-heading">
            <TradingAccountsTable />
        </section>
    );
}
