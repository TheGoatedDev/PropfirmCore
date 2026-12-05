import { createFileRoute } from "@tanstack/react-router";
import { EditBroker } from "@/features/brokers/edit-broker.tsx";

export const Route = createFileRoute("/_app/brokers/$id")({
    component: EditBrokerRoute,
    staticData: { crumb: "Broker" },
});

function EditBrokerRoute() {
    const { id } = Route.useParams();
    return <EditBroker id={id} />;
}
