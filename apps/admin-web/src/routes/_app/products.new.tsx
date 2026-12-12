import { createFileRoute } from "@tanstack/react-router";
import { NewProduct } from "@/features/firm/new-product.tsx";
import { requires } from "@/hooks/use-access.ts";

export const Route = createFileRoute("/_app/products/new")({
    beforeLoad: requires("firm", "write"),
    component: NewProduct,
    staticData: { crumb: "New product" },
});
