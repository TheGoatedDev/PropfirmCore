import { createFileRoute } from "@tanstack/react-router";
import { EditProduct } from "@/features/firm/edit-product.tsx";

export const Route = createFileRoute("/_app/products/$id")({
    component: EditProductRoute,
    staticData: { crumb: "Product" },
});

function EditProductRoute() {
    const { id } = Route.useParams();
    return <EditProduct id={id} />;
}
