import { createFileRoute, stripSearchParams } from "@tanstack/react-router";
import {
    PayoutsTable,
    payoutSearchDefaults,
    payoutSearchSchema,
} from "@/features/payouts/payouts-table.tsx";
import { requires } from "@/hooks/use-access.ts";

export const Route = createFileRoute("/_app/payouts")({
    validateSearch: payoutSearchSchema,
    search: { middlewares: [stripSearchParams(payoutSearchDefaults)] },
    beforeLoad: requires("payout", "list"),
    component: Payouts,
    staticData: { crumb: "Payouts" },
});

function Payouts() {
    return <PayoutsTable />;
}
