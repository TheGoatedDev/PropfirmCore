import { createFileRoute } from "@tanstack/react-router";
import { AccountDetail } from "@/features/trading-accounts/account-detail.tsx";

export const Route = createFileRoute("/_app/trading-accounts/$id")({
    component: AccountDetailRoute,
    staticData: { crumb: "Trading account" },
});

function AccountDetailRoute() {
    const { id } = Route.useParams();
    return <AccountDetail id={id} />;
}
