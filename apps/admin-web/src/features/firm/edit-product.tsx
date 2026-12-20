import { errorMessage, getFirmQueryKey } from "@propfirmcore/api-client";
import type { ProductWrite } from "@propfirmcore/contracts/firm";
import { EmptyNote } from "@propfirmcore/ui/components/page-section";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchFirm, saveFirmSlice } from "@/features/firm/firm-api.ts";
import { ProductForm } from "@/features/firm/product-form.tsx";
import { useUi } from "@/hooks/use-ui.ts";

export function EditProduct({ id }: { id: string }) {
    const setError = useUi((s) => s.setError);
    const qc = useQueryClient();
    const firm = useQuery({ queryKey: getFirmQueryKey(), queryFn: fetchFirm });
    const save = useMutation({
        mutationFn: (next: ProductWrite) =>
            saveFirmSlice((current) => {
                if (!current.products.some((p) => p.id === id)) {
                    throw new Error("Product not found");
                }
                return {
                    ...current,
                    products: current.products.map((p) =>
                        p.id === id ? { ...next, id } : p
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
    const product = firm.data.products.find((p) => p.id === id);
    if (!product) {
        return <EmptyNote>Product not found.</EmptyNote>;
    }

    return (
        <div>
            <ProductForm
                brands={firm.data.brands}
                brokers={firm.data.brokers}
                onSave={save.mutate}
                product={product}
                saving={save.isPending}
            />
        </div>
    );
}
