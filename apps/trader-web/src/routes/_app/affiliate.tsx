import { createFileRoute, redirect } from "@tanstack/react-router";
import { AffiliatePage } from "@/features/affiliates/affiliate-page.tsx";

export const Route = createFileRoute("/_app/affiliate")({
    beforeLoad: ({ context }) => {
        if (!context.me.affiliates) {
            throw redirect({ to: "/" });
        }
    },
    component: AffiliatePage,
    staticData: { crumb: "Affiliate" },
});
