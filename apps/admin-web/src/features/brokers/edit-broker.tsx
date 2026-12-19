import { errorMessage, getFirmQueryKey } from "@propfirmcore/api-client";
import type { BrokerWrite } from "@propfirmcore/contracts/firm";
import { EmptyNote } from "@propfirmcore/ui/components/page-section";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BrokerCredentials } from "@/features/brokers/broker-credentials.tsx";
import { BrokerForm } from "@/features/brokers/broker-form.tsx";
import { fetchFirm, saveFirmSlice } from "@/features/firm/firm-api.ts";
import { useCan } from "@/hooks/use-access.ts";
import { useUi } from "@/hooks/use-ui.ts";

export function EditBroker({ id }: { id: string }) {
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
                        b.id === id ? { ...broker, id } : b
                    ),
                };
            }),
        onSuccess: (data) => {
            setError(null);
            qc.setQueryData(getFirmQueryKey(), data);
        },
        onError: (err) => setError(errorMessage(err, "Save failed")),
    });

    if (firm.isPending) {
        return <EmptyNote>Loading…</EmptyNote>;
    }
    if (firm.isError || !firm.data) {
        return (
            <EmptyNote>
                {errorMessage(firm.error, "Could not load firm")}
            </EmptyNote>
        );
    }
    const broker = firm.data.brokers.find((b) => b.id === id);
    if (!broker) {
        return <EmptyNote>Broker not found.</EmptyNote>;
    }

    return (
        <div>
            <BrokerForm
                broker={broker}
                onSave={(next) => save.mutate(next)}
                saving={save.isPending}
            />
            {can("broker", "credentials") && (
                <BrokerCredentials broker={broker} />
            )}
        </div>
    );
}
