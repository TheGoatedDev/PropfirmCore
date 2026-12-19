import type { KycAdminView } from "@propfirmcore/contracts/kyc";
import { StatusBadge } from "@propfirmcore/ui/components/status-badge";
import { formatEnum } from "@propfirmcore/ui/lib/format";
import { kycProviderLabel, kycStatusLabel } from "@propfirmcore/ui/lib/kyc";
import { ExternalLink } from "lucide-react";

/** Badge plus the last failure reason. */
export function KycStatus({ kyc }: { kyc: KycAdminView }) {
    return (
        <span className="inline-flex flex-wrap items-center gap-2">
            <StatusBadge data-testid="kyc-status" status={kyc.kycStatus}>
                {kycStatusLabel[kyc.kycStatus]}
            </StatusBadge>
            {kyc.kycLastError && kyc.kycStatus !== "verified" ? (
                <span className="text-muted-foreground text-xs">
                    {formatEnum(kyc.kycLastError)}
                </span>
            ) : null}
        </span>
    );
}

/** Where staff look at the check itself: the provider's page, or its ref to search for. */
export function KycCheck({ kyc }: { kyc: KycAdminView }) {
    if (!(kyc.kycProvider && kyc.kycProviderRef)) {
        return null;
    }
    const name = kycProviderLabel[kyc.kycProvider];
    if (kyc.kycDashboardUrl) {
        return (
            <a
                className="text-primary inline-flex items-center gap-1 text-sm underline-offset-4 hover:underline"
                data-testid="kyc-dashboard-link"
                href={kyc.kycDashboardUrl}
                rel="noopener noreferrer"
                target="_blank"
            >
                Open in {name}
                <ExternalLink aria-hidden className="size-3.5" />
            </a>
        );
    }
    return (
        <span className="text-sm">
            {name}{" "}
            <code className="bg-muted rounded px-1 py-0.5 text-xs select-all">
                {kyc.kycProviderRef}
            </code>
        </span>
    );
}
