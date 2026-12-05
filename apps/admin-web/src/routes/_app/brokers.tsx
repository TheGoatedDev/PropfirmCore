import { createFileRoute, Outlet } from "@tanstack/react-router";
import { requires } from "@/hooks/use-access.ts";

export const Route = createFileRoute("/_app/brokers")({
    beforeLoad: requires("firm", "read"),
    staticData: { crumb: "Brokers" },
    component: () => <Outlet />,
});
