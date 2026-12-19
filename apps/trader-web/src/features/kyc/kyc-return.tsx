import { getMeQueryKey } from "@propfirmcore/api-client";
import type { Me } from "@propfirmcore/contracts/auth";
import {
    Alert,
    AlertDescription,
    AlertTitle,
} from "@propfirmcore/ui/components/alert";
import { buttonVariants } from "@propfirmcore/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CircleCheck, Clock } from "lucide-react";
import { useState } from "react";
import { loadMe } from "@/lib/api.ts";
import { KycNotice } from "./kyc-banner.tsx";
import { useLiveMe } from "./use-me.ts";

/** Provider webhooks usually land within seconds; stop polling after a minute. */
const pollForMs = 60_000;

/** Where the provider sends the trader back: polls /me until the check settles. */
export function KycReturn() {
    const initial = useLiveMe();
    const [since] = useState(() => Date.now());
    const me = useQuery({
        queryKey: getMeQueryKey(),
        queryFn: loadMe,
        initialData: initial,
        refetchOnMount: "always",
        refetchInterval: (q) => {
            const status = (q.state.data as Me | null)?.kycStatus;
            const open = status === "none" || status === "pending";
            return open && Date.now() - since < pollForMs ? 2000 : false;
        },
    });
    const live = (me.data ?? initial) as Me;
    const waiting = live.kycStatus === "none" || live.kycStatus === "pending";
    const timedOut = waiting && Date.now() - since >= pollForMs;

    return (
        <div
            aria-live="polite"
            className="max-w-xl space-y-4"
            data-status={live.kycStatus}
            data-testid="kyc-return"
        >
            <ReturnResult live={live} timedOut={timedOut} waiting={waiting} />
            <Link className={buttonVariants({ variant: "outline" })} to="/">
                Home
            </Link>
        </div>
    );
}

function ReturnResult({
    live,
    timedOut,
    waiting,
}: {
    live: Me;
    timedOut: boolean;
    waiting: boolean;
}) {
    if (live.kycStatus === "verified") {
        return (
            <Alert>
                <CircleCheck aria-hidden />
                <AlertTitle>Identity verified</AlertTitle>
                <AlertDescription>
                    Payouts and funded accounts are open to you.
                </AlertDescription>
            </Alert>
        );
    }
    if (waiting) {
        return (
            <Alert>
                <Clock aria-hidden />
                <AlertTitle>Checking your documents</AlertTitle>
                <AlertDescription>
                    {timedOut
                        ? "Still checking. This can take a few minutes; the banner updates when the result arrives."
                        : "This page updates by itself once the result arrives."}
                </AlertDescription>
            </Alert>
        );
    }
    return <KycNotice me={live} testId="kyc-return-result" />;
}
