import { createFileRoute } from "@tanstack/react-router";
import { AffiliateDetail } from "@/features/affiliates/affiliate-detail.tsx";

export const Route = createFileRoute("/_app/affiliates/$id")({
    component: AffiliateDetailRoute,
    staticData: { crumb: "Affiliate" },
});

function AffiliateDetailRoute() {
    const { id } = Route.useParams();
    return <AffiliateDetail id={id} />;
}
