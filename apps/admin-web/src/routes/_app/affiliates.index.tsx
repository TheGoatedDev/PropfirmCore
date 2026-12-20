import { createFileRoute } from "@tanstack/react-router";
import { AffiliatesTable } from "@/features/affiliates/affiliates-table.tsx";

export const Route = createFileRoute("/_app/affiliates/")({
    component: AffiliatesTable,
});
