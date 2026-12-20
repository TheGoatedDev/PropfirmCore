import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { BrandingPage } from "@/features/firm/branding-page.tsx";

export const Route = createFileRoute("/_app/firm/branding")({
    validateSearch: z.object({ brand: z.string().optional().catch(undefined) }),
    component: BrandingPage,
    staticData: { crumb: "Branding" },
});
