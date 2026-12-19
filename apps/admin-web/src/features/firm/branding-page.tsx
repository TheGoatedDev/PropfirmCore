import { errorMessage, getFirmQueryKey } from "@propfirmcore/api-client";
import type { Brand } from "@propfirmcore/contracts/brand";
import { brandView } from "@propfirmcore/contracts/brand";
import type { FirmView } from "@propfirmcore/contracts/firm";
import { useSetBrand } from "@propfirmcore/ui/components/brand";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BrandingForm } from "@/features/firm/branding-form.tsx";
import { fetchFirm, saveFirmSlice } from "@/features/firm/firm-api.ts";
import { useUi } from "@/hooks/use-ui.ts";

export function BrandingPage() {
    const setError = useUi((s) => s.setError);
    const setBrand = useSetBrand();
    const qc = useQueryClient();
    const firm = useQuery({ queryKey: getFirmQueryKey(), queryFn: fetchFirm });
    const save = useMutation({
        // shortcut: edits the default Brand only, until the Brand picker lands.
        mutationFn: (brand: Brand) =>
            saveFirmSlice((current) => ({
                ...current,
                brands: current.brands.map((b, i) =>
                    i === 0
                        ? {
                              ...brand,
                              id: b.id,
                              name: b.name,
                              hosts: b.hosts,
                              listed: b.listed,
                          }
                        : b
                ),
            })),
        onSuccess: (data: FirmView) => {
            setError(null);
            qc.setQueryData(getFirmQueryKey(), data);
            setBrand(brandView(data.name, data.brands[0], data.brands));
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
        <BrandingForm
            brand={firm.data.brands[0]}
            name={firm.data.name}
            onSave={save.mutate}
            saving={save.isPending}
        />
    );
}
