import { createFileRoute, Outlet } from "@tanstack/react-router";
import { requires } from "@/hooks/use-access.ts";

export const Route = createFileRoute("/_app/affiliates")({
    beforeLoad: requires("affiliate", "list"),
    staticData: { crumb: "Affiliates" },
    component: () => <Outlet />,
});
