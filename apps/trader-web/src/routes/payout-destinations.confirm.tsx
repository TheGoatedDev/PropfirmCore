import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { ConfirmDestination } from "@/features/payout-destinations/confirm-destination.tsx";

export const Route = createFileRoute("/payout-destinations/confirm")({
    validateSearch: z.object({ token: z.string().catch("") }),
    ssr: false,
    component: ConfirmRoute,
});

function ConfirmRoute() {
    const { token } = Route.useSearch();
    return <ConfirmDestination token={token} />;
}
