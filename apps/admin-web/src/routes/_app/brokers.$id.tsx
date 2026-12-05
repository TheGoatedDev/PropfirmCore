import { errorMessage, getFirmQueryKey } from "@propfirmcore/api-client";
import type { BrokerWrite } from "@propfirmcore/contracts/firm";
import { EmptyNote } from "@propfirmcore/ui/components/page-section";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useCan } from "../../access.ts";
import { BrokerCredentials } from "../../broker-credentials.tsx";
import { BrokerForm } from "../../broker-form.tsx";
import { fetchFirm, saveFirmSlice } from "../../firm-api.ts";
import { useUi } from "../../stores/ui.ts";

export const Route = createFileRoute("/_app/brokers/$id")({
    component: EditBroker,
    staticData: { crumb: "Broker" },
});

function EditBroker() {
    const { id } = Route.useParams();
    const can = useCan();
    const setError = useUi((s) => s.setError);
    const qc = useQueryClient();
    const firm = useQuery({ queryKey: getFirmQueryKey(), queryFn: fetchFirm });
    const save = useMutation({
        mutationFn: (broker: BrokerWrite) =>
            saveFirmSlice((current) => {
                if (!current.brokers.some((b) => b.id === id)) {
                    throw new Error("Broker not found");
                }
                return {
                    ...current,
                    brokers: current.brokers.map((b) =>
                        b.id === id ? { ...broker, id } : b,
                    ),
                };
            }),
        onSuccess: (data) => {
            setError(null);
            qc.setQueryData(getFirmQueryKey(), data);
        },
        onError: (err) => setError(errorMessage(err, "Save failed")),
    });

    if (firm.isPending) return <EmptyNote>Loading…</EmptyNote>;
    if (firm.isError || !firm.data) {
        return (
            <EmptyNote>
                {errorMessage(firm.error, "Could not load firm")}
            </EmptyNote>
        );
    }
    const broker = firm.data.brokers.find((b) => b.id === id);
    if (!broker) return <EmptyNote>Broker not found.</EmptyNote>;

    return (
        <div>
            <BrokerForm
                broker={broker}
                saving={save.isPending}
                onSave={(next) => save.mutate(next)}
            />
            {can("broker", "credentials") && (
                <BrokerCredentials broker={broker} />
            )}
        </div>
    );
}
