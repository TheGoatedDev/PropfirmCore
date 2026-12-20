import { errorMessage, getFirmQueryKey } from "@propfirmcore/api-client";
import type { FirmSettings } from "@propfirmcore/contracts/firm";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckoutKeys } from "@/features/firm/checkout-keys.tsx";
import { fetchFirm, saveFirmSlice } from "@/features/firm/firm-api.ts";
import { FirmSettingsForm } from "@/features/firm/firm-settings-form.tsx";
import { KycKeys } from "@/features/firm/kyc-keys.tsx";
import { PayoutRailKeys } from "@/features/firm/payout-rail-keys.tsx";
import { useCan } from "@/hooks/use-access.ts";
import { useUi } from "@/hooks/use-ui.ts";

export function FirmPage() {
    const setError = useUi((s) => s.setError);
    const can = useCan();
    const qc = useQueryClient();
    const firm = useQuery({ queryKey: getFirmQueryKey(), queryFn: fetchFirm });
    const save = useMutation({
        mutationFn: (settings: FirmSettings) =>
            saveFirmSlice((current) => ({
                ...settings,
                brands: current.brands,
                brokers: current.brokers,
                products: current.products,
            })),
        onSuccess: (data) => {
            setError(null);
            qc.setQueryData(getFirmQueryKey(), data);
        },
        onError: (err) => setError(errorMessage(err, "Save failed")),
    });

    if (firm.isPending) {
        return <p>Loading</p>;
    }
    if (firm.isError || !firm.data) {
        return <p>{errorMessage(firm.error, "Could not load firm")}</p>;
    }

    return (
        <div data-testid="firm-heading">
            <FirmSettingsForm
                firm={firm.data}
                onSave={save.mutate}
                saving={save.isPending}
            />
            {can("checkout", "credentials") ? <CheckoutKeys /> : null}
            {can("payout", "credentials") ? <PayoutRailKeys /> : null}
            {can("kyc", "credentials") ? (
                <KycKeys
                    initial={
                        firm.data.modules.kyc.provider === "manual"
                            ? undefined
                            : firm.data.modules.kyc.provider
                    }
                />
            ) : null}
        </div>
    );
}
