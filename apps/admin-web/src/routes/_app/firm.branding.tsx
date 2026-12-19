import { createFileRoute } from "@tanstack/react-router";
import { BrandingPage } from "@/features/firm/branding-page.tsx";

export const Route = createFileRoute("/_app/firm/branding")({
    component: BrandingPage,
    staticData: { crumb: "Branding" },
});
