import { createFileRoute } from "@tanstack/react-router";
import { KycReturn } from "@/features/kyc/kyc-return.tsx";

export const Route = createFileRoute("/_app/kyc/return")({
    component: KycReturn,
    staticData: { crumb: "Verification" },
});
