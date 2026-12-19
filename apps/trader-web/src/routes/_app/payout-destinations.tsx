import { createFileRoute } from "@tanstack/react-router";
import { PayoutDestinations } from "@/features/payout-destinations/payout-destinations.tsx";

export const Route = createFileRoute("/_app/payout-destinations")({
    component: PayoutDestinations,
    staticData: { crumb: "Payout destinations" },
});
