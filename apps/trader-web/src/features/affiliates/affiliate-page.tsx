import {
    errorMessage,
    getMyAffiliateQueryKey,
    getMyAffiliateQueryOptions,
    joinAffiliates,
} from "@propfirmcore/api-client";
import type { AffiliateMe } from "@propfirmcore/contracts/affiliates";
import { Alert, AlertTitle } from "@propfirmcore/ui/components/alert";
import { Button } from "@propfirmcore/ui/components/button";
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from "@propfirmcore/ui/components/card";
import { DescriptionList } from "@propfirmcore/ui/components/description-list";
import { Input } from "@propfirmcore/ui/components/input";
import { PageSection } from "@propfirmcore/ui/components/page-section";
import { toast } from "@propfirmcore/ui/components/sonner";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy } from "lucide-react";
import type { FocusEvent } from "react";
import { useCallback } from "react";
import { useUi } from "@/hooks/use-ui.ts";

/** The link an Affiliate shares: any page with `?ref=<code>`. */
export function referralLink(origin: string, code: string): string {
    return `${origin}/?ref=${code}`;
}

function JoinCard() {
    const setError = useUi((s) => s.setError);
    const qc = useQueryClient();
    const join = useMutation({
        mutationFn: () => joinAffiliates(),
        onSuccess: (data) => {
            setError(null);
            qc.setQueryData(getMyAffiliateQueryKey(), data);
        },
        onError: (error) => setError(errorMessage(error, "Could not join")),
    });
    const onJoin = useCallback(() => join.mutate(), [join]);
    return (
        <Card>
            <CardHeader>
                <CardTitle>Refer traders, earn Commission</CardTitle>
                <CardDescription>
                    Get a referral link. When someone signs up through it, you
                    earn Commission on what they buy.
                </CardDescription>
            </CardHeader>
            <CardContent>
                <Button
                    data-testid="affiliate-join"
                    disabled={join.isPending}
                    onClick={onJoin}
                >
                    Get my referral link
                </Button>
            </CardContent>
        </Card>
    );
}

function selectAll(e: FocusEvent<HTMLInputElement>) {
    e.currentTarget.select();
}

function CodeSection({ affiliate }: { affiliate: AffiliateMe }) {
    const link = referralLink(window.location.origin, affiliate.code);
    const copy = useCallback(async () => {
        try {
            await navigator.clipboard.writeText(link);
            toast.success("Link copied");
        } catch {
            toast.error("Copy failed. Select the link and copy it.");
        }
    }, [link]);
    const onCopy = useCallback(() => void copy(), [copy]);
    return (
        <PageSection title="Your referral link">
            {affiliate.disabled ? (
                <Alert data-testid="affiliate-disabled" variant="warning">
                    <AlertTitle>
                        Your code is disabled. New sign-ups are not referred to
                        you.
                    </AlertTitle>
                </Alert>
            ) : null}
            <div className="flex max-w-xl gap-2">
                <Input
                    aria-label="Referral link"
                    data-testid="affiliate-link"
                    onFocus={selectAll}
                    readOnly
                    value={link}
                />
                <Button
                    aria-label="Copy link"
                    onClick={onCopy}
                    type="button"
                    variant="outline"
                >
                    <Copy />
                    <span className="max-sm:sr-only">Copy</span>
                </Button>
            </div>
            <DescriptionList
                items={[
                    [
                        "Code",
                        <code data-testid="affiliate-code" key="c">
                            {affiliate.code}
                        </code>,
                    ],
                ]}
            />
        </PageSection>
    );
}

export function AffiliatePage() {
    const me = useQuery({
        ...getMyAffiliateQueryOptions(),
        retry: false,
    });
    if (me.status === "pending") {
        return <p>Loading</p>;
    }
    if (!me.data) {
        return <JoinCard />;
    }
    return <CodeSection affiliate={me.data} />;
}
