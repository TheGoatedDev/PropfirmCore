import type { Me } from "@propfirmcore/contracts/auth";
import {
    Alert,
    AlertDescription,
    AlertTitle,
} from "@propfirmcore/ui/components/alert";
import { useBrand } from "@propfirmcore/ui/components/brand";
import { Clock, ShieldAlert } from "lucide-react";
import { kycBannerState } from "./kyc-banner-state.ts";

export function KycBanner({ me }: { me: Me }) {
    const brand = useBrand();
    const state = kycBannerState(me, brand?.supportEmail ?? undefined);
    if (!state) {
        return null;
    }
    const Icon = me.kycStatus === "pending" ? Clock : ShieldAlert;
    return (
        <Alert data-testid="kyc-banner" variant={state.tone}>
            <Icon aria-hidden />
            <AlertTitle>{state.title}</AlertTitle>
            {state.body ? (
                <AlertDescription>{state.body}</AlertDescription>
            ) : null}
        </Alert>
    );
}
