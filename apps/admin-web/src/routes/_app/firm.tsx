import { createFileRoute } from "@tanstack/react-router";
import { FirmPage } from "@/features/firm/firm-page.tsx";
import { requires } from "@/hooks/use-access.ts";

export const Route = createFileRoute("/_app/firm")({
    beforeLoad: requires("firm", "read"),
    component: FirmPage,
    staticData: { crumb: "Firm" },
});
