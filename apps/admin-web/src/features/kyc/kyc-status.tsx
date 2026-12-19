import type { KycAdminView } from "@propfirmcore/contracts/kyc";
import { StatusBadge } from "@propfirmcore/ui/components/status-badge";
import { formatEnum } from "@propfirmcore/ui/lib/format";
import { kycStatusLabel } from "@propfirmcore/ui/lib/kyc";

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
