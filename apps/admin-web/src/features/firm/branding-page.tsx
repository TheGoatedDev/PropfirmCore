import { errorMessage, getFirmQueryKey } from "@propfirmcore/api-client";
import type { Brand } from "@propfirmcore/contracts/brand";
import { brandView } from "@propfirmcore/contracts/brand";
import type { FirmView } from "@propfirmcore/contracts/firm";
import { useSetBrand } from "@propfirmcore/ui/components/brand";
import { Button } from "@propfirmcore/ui/components/button";
import { useConfirm } from "@propfirmcore/ui/components/confirm-dialog";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@propfirmcore/ui/components/select";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { Plus, Trash2 } from "lucide-react";
import { useCallback } from "react";
import { BrandingForm } from "@/features/firm/branding-form.tsx";
import type { identityOf } from "@/features/firm/branding-model.ts";
import { fetchFirm, saveFirmSlice } from "@/features/firm/firm-api.ts";
import { useCan } from "@/hooks/use-access.ts";
import { useUi } from "@/hooks/use-ui.ts";

const route = getRouteApi("/_app/firm/branding");

/** A new Brand id: lowercase, starts with a letter, as brandIdSchema wants. */
function newBrandId(): string {
    return `b${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
}

export function BrandingPage() {
    const setError = useUi((s) => s.setError);
    const setBrand = useSetBrand();
    const can = useCan();
    const confirm = useConfirm();
    const qc = useQueryClient();
    const navigate = route.useNavigate();
    const { brand: picked } = route.useSearch();
    const firm = useQuery({ queryKey: getFirmQueryKey(), queryFn: fetchFirm });
    const brands = firm.data?.brands ?? [];
    const current = brands.find((b) => b.id === picked) ?? brands[0];

    const saved = useCallback(
        (data: FirmView) => {
            setError(null);
            qc.setQueryData(getFirmQueryKey(), data);
            // Admin shows the default Brand.
            setBrand(brandView(data.name, data.brands[0], data.brands));
        },
        [qc, setBrand, setError]
    );
    const pick = useCallback(
        (id: string | null) =>
            void navigate({
                search: { brand: id ?? undefined },
                replace: true,
            }),
        [navigate]
    );
    const save = useMutation({
        mutationFn: (next: Brand & ReturnType<typeof identityOf>) =>
            saveFirmSlice((live) => ({
                ...live,
                brands: live.brands.map((b) =>
                    b.id === current?.id ? { ...next, id: b.id } : b
                ),
            })),
        onSuccess: saved,
        onError: (err) => setError(errorMessage(err, "Save failed")),
    });
    const add = useMutation({
        mutationFn: async () => {
            const id = newBrandId();
            const data = await saveFirmSlice((live) => ({
                ...live,
                brands: [
                    ...live.brands,
                    {
                        id,
                        name: "New brand",
                        hosts: [],
                        listed: false,
                        defaultMode: "system" as const,
                    },
                ],
            }));
            return { data, id };
        },
        onSuccess: ({ data, id }) => {
            saved(data);
            pick(id);
        },
        onError: (err) => setError(errorMessage(err, "Add failed")),
    });
    const remove = useMutation({
        mutationFn: (id: string) =>
            saveFirmSlice((live) => ({
                ...live,
                brands: live.brands.filter((b) => b.id !== id),
            })),
        onSuccess: (data) => {
            saved(data);
            pick(data.brands[0].id);
        },
        // A Brand with Products is refused (422 at products.N.brandId).
        onError: (err) =>
            setError(
                errorMessage(
                    err,
                    "Remove failed. Move or delete its products first."
                )
            ),
    });
    const onRemove = useCallback(async () => {
        if (!current) {
            return;
        }
        const ok = await confirm({
            title: `Remove ${current.name}?`,
            description:
                "Its hosts show the first Brand afterwards. A Brand that still has products cannot be removed.",
            confirmLabel: "Remove brand",
            variant: "destructive",
        });
        if (ok) {
            remove.mutate(current.id);
        }
    }, [confirm, current, remove]);
    const onAdd = useCallback(() => add.mutate(), [add]);

    if (firm.isPending) {
        return <p>Loading</p>;
    }
    if (firm.isError || !(firm.data && current)) {
        return <p>{errorMessage(firm.error, "Could not load firm")}</p>;
    }
    const isDefault = current.id === brands[0]?.id;

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
                <Select onValueChange={pick} value={current.id}>
                    <SelectTrigger
                        aria-label="Brand"
                        className="w-56"
                        data-testid="brand-picker"
                    >
                        <SelectValue>
                            {(v: string) => {
                                const b = brands.find((x) => x.id === v);
                                return b
                                    ? `${b.name}${b.id === brands[0]?.id ? " (default)" : ""}`
                                    : v;
                            }}
                        </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                        {brands.map((b, i) => (
                            <SelectItem key={b.id} value={b.id}>
                                {b.name}
                                {i === 0 ? " (default)" : ""}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
                {can("firm", "write") ? (
                    <>
                        <Button
                            data-testid="brand-add"
                            disabled={add.isPending}
                            onClick={onAdd}
                            variant="outline"
                        >
                            <Plus />
                            Add brand
                        </Button>
                        {isDefault ? null : (
                            <Button
                                data-testid="brand-remove"
                                disabled={remove.isPending}
                                onClick={onRemove}
                                variant="outline"
                            >
                                <Trash2 />
                                Remove
                            </Button>
                        )}
                    </>
                ) : null}
            </div>
            <BrandingForm
                brand={current}
                key={current.id}
                onSave={save.mutate}
                saving={save.isPending}
            />
        </div>
    );
}
