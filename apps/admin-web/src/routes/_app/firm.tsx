import { createFileRoute, Outlet } from "@tanstack/react-router";
import { requires } from "@/hooks/use-access.ts";

export const Route = createFileRoute("/_app/firm")({
    beforeLoad: requires("firm", "read"),
    staticData: { crumb: "Firm" },
    component: () => <Outlet />,
});
