import type { Me } from "@propfirmcore/contracts/auth";
import {
    Alert,
    AlertDescription,
    AlertTitle,
} from "@propfirmcore/ui/components/alert";
import { useBrand } from "@propfirmcore/ui/components/brand";
import { Clock, ShieldAlert } from "lucide-react";
import { kycBannerState } from "./kyc-banner-state.ts";
import { useLiveMe } from "./use-me.ts";
import { VerifyIdentityButton } from "./verify-identity-button.tsx";

export function KycNotice({
    me,
    testId = "kyc-banner",
    title,
}: {
    me: Me;
    testId?: string;
    /** Replaces the state's title, e.g. where a blocked action asks for KYC. */
    title?: string;
}) {
    const brand = useBrand();
    const state = kycBannerState(me, brand?.supportEmail ?? undefined);
    if (!state) {
        return null;
    }
    const Icon = me.kycStatus === "pending" ? Clock : ShieldAlert;
    return (
        <Alert
            data-kyc-status={me.kycStatus}
            data-testid={testId}
            variant={state.tone}
        >
            <Icon aria-hidden />
            <AlertTitle>{title ?? state.title}</AlertTitle>
            {state.body || state.action ? (
                <AlertDescription className="flex flex-wrap items-center gap-3">
                    {state.body ? <span>{state.body}</span> : null}
                    {state.action ? (
                        <VerifyIdentityButton
                            retry={state.action === "retry"}
                            size="sm"
                        />
                    ) : null}
                </AlertDescription>
            ) : null}
        </Alert>
    );
}

export function KycBanner() {
    return <KycNotice me={useLiveMe()} />;
}
