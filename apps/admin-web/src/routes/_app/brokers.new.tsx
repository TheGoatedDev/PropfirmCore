import { createFileRoute } from "@tanstack/react-router";
import { NewBroker } from "@/features/brokers/new-broker.tsx";
import { requires } from "@/hooks/use-access.ts";

export const Route = createFileRoute("/_app/brokers/new")({
    beforeLoad: requires("firm", "write"),
    component: NewBroker,
    staticData: { crumb: "New broker" },
});
