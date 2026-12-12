import { createFileRoute, stripSearchParams } from "@tanstack/react-router";
import { ProductCatalog } from "@/features/checkout/product-catalog.tsx";
import {
    accountSearchDefaults,
    accountSearchSchema,
    TradingAccountsTable,
} from "@/features/trading-accounts/trading-accounts-table.tsx";

export const Route = createFileRoute("/_app/")({
    validateSearch: accountSearchSchema,
    search: { middlewares: [stripSearchParams(accountSearchDefaults)] },
    component: Dashboard,
    staticData: { crumb: "Home" },
});

function Dashboard() {
    return (
        <>
            <ProductCatalog />
            <section>
                <h2
                    className="mb-3 text-base font-medium"
                    data-testid="accounts-heading"
                >
                    Trading accounts
                </h2>
                <TradingAccountsTable />
            </section>
        </>
    );
}
