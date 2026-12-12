import { createFileRoute } from "@tanstack/react-router";
import { Overview } from "@/features/stats/overview.tsx";

export const Route = createFileRoute("/_app/")({
    component: Overview,
    staticData: { crumb: "Home" },
});
