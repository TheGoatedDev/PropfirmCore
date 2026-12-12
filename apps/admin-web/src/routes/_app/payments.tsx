import { createFileRoute, stripSearchParams } from "@tanstack/react-router";
import {
    PaymentsTable,
    paymentSearchDefaults,
    paymentSearchSchema,
} from "@/features/checkout/payments-table.tsx";
import { requires } from "@/hooks/use-access.ts";

export const Route = createFileRoute("/_app/payments")({
    validateSearch: paymentSearchSchema,
    search: { middlewares: [stripSearchParams(paymentSearchDefaults)] },
    beforeLoad: requires("payment", "list"),
    component: Payments,
    staticData: { crumb: "Payments" },
});

function Payments() {
    return <PaymentsTable />;
}
