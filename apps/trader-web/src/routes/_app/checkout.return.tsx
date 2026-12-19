import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { CheckoutReturn } from "@/features/checkout/checkout-return.tsx";

export const Route = createFileRoute("/_app/checkout/return")({
    validateSearch: z.object({ payment: z.string().min(1) }),
    component: CheckoutReturnRoute,
    staticData: { crumb: "Payment" },
});

function CheckoutReturnRoute() {
    const { payment } = Route.useSearch();
    return <CheckoutReturn paymentId={payment} />;
}
