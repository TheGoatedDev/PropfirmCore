import { Button } from "@propfirmcore/ui/components/button";
import {
    createFileRoute,
    stripSearchParams,
    useNavigate,
} from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useCallback } from "react";
import {
    ProductsTable,
    productSearchDefaults,
    productSearchSchema,
} from "@/features/firm/products-table.tsx";
import { useCan } from "@/hooks/use-access.ts";

export const Route = createFileRoute("/_app/products/")({
    validateSearch: productSearchSchema,
    search: { middlewares: [stripSearchParams(productSearchDefaults)] },
    component: Products,
});

function Products() {
    const navigate = useNavigate();
    const can = useCan();
    const add = useCallback(
        () => void navigate({ to: "/products/new" }),
        [navigate]
    );
    return (
        <ProductsTable
            actions={
                can("firm", "write") && (
                    <Button data-testid="add-product" onClick={add}>
                        <Plus />
                        Add product
                    </Button>
                )
            }
        />
    );
}
