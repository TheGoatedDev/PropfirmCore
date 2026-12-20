import {
    errorMessage,
    fetchAll,
    getMyAffiliateQueryKey,
    getMyAffiliateQueryOptions,
    getMyEarningsQueryOptions,
    joinAffiliates,
    listMyCommissionEntries,
    listMyCommissionEntriesQueryKey,
    listMyReferrals,
    listMyReferralsQueryKey,
} from "@propfirmcore/api-client";
import type { AffiliateMe } from "@propfirmcore/contracts/affiliates";
import { entryState } from "@propfirmcore/contracts/affiliates";
import { fromMinor } from "@propfirmcore/contracts/shared";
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
import {
    EmptyNote,
    PageSection,
} from "@propfirmcore/ui/components/page-section";
import { useShowMore } from "@propfirmcore/ui/components/show-more";
import { toast } from "@propfirmcore/ui/components/sonner";
import { StatusBadge } from "@propfirmcore/ui/components/status-badge";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@propfirmcore/ui/components/table";
import {
    formatAmount,
    formatDateTime,
    formatEnum,
    formatPercent,
} from "@propfirmcore/ui/lib/format";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy } from "lucide-react";
import type { FocusEvent } from "react";
import { useCallback } from "react";
import { useUi } from "@/hooks/use-ui.ts";

/**
 * The link an Affiliate shares. Any page reads `?ref=<code>`, but `/` redirects
 * signed-out visitors before the code is read, so point at sign-up.
 */
export function referralLink(origin: string, code: string): string {
    return `${origin}/signup?ref=${code}`;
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

function EarningsSection() {
    const totals = useQuery(getMyEarningsQueryOptions());
    const list = useQuery({
        queryKey: listMyCommissionEntriesQueryKey(),
        queryFn: () =>
            fetchAll((cursor) =>
                listMyCommissionEntries({
                    query: { limit: 200, cursor, sort: "-createdAt" },
                })
            ),
    });
    const rows = list.data ?? [];
    const { visible, footer } = useShowMore(rows);
    const t = totals.data;
    const money = (minor: number, currency: string) =>
        `${formatAmount(fromMinor(minor, currency))} ${currency}`;
    return (
        <PageSection data-testid="affiliate-earnings" title="Earnings">
            {t ? (
                <DescriptionList
                    data-testid="affiliate-totals"
                    items={[
                        ["Payable", money(t.payable, t.currency)],
                        ["Waiting on a dispute", money(t.held, t.currency)],
                        ["Paid to you", money(t.paid, t.currency)],
                    ]}
                />
            ) : null}
            {rows.length === 0 ? (
                <EmptyNote>
                    {list.isLoading
                        ? "Loading…"
                        : "No Commission yet. You earn it when someone you referred buys a product."}
                </EmptyNote>
            ) : (
                <>
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Date</TableHead>
                                <TableHead>Entry</TableHead>
                                <TableHead className="hidden sm:table-cell">
                                    Status
                                </TableHead>
                                <TableHead className="text-right">
                                    Amount
                                </TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {visible.map((e) => (
                                <TableRow key={e.id}>
                                    <TableCell className="whitespace-normal tabular-nums">
                                        {formatDateTime(e.createdAt)}
                                    </TableCell>
                                    <TableCell className="whitespace-normal">
                                        {formatEnum(e.kind)}
                                        {e.rate === null
                                            ? null
                                            : ` at ${formatPercent(e.rate)}`}
                                        {e.note ? (
                                            <span className="text-muted-foreground block text-xs">
                                                {e.note}
                                            </span>
                                        ) : null}
                                        {/* Narrow screens have no Status column. */}
                                        <span className="mt-1 block sm:hidden">
                                            <StatusBadge
                                                status={entryState(e)}
                                            />
                                        </span>
                                    </TableCell>
                                    <TableCell className="hidden sm:table-cell">
                                        <StatusBadge status={entryState(e)} />
                                    </TableCell>
                                    <TableCell className="text-right tabular-nums">
                                        {formatAmount(
                                            fromMinor(e.amount, e.currency)
                                        )}
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                    {footer}
                </>
            )}
        </PageSection>
    );
}

function ReferralsSection() {
    const list = useQuery({
        queryKey: listMyReferralsQueryKey(),
        queryFn: () =>
            fetchAll((cursor) =>
                listMyReferrals({
                    query: { limit: 200, cursor, sort: "-createdAt" },
                })
            ),
    });
    const rows = list.data ?? [];
    const { visible, footer } = useShowMore(rows);
    return (
        <PageSection
            data-testid="affiliate-referrals"
            title={`Referrals (${rows.length})`}
        >
            {rows.length === 0 ? (
                <EmptyNote>
                    {list.isLoading
                        ? "Loading…"
                        : "No one has signed up with your link yet."}
                </EmptyNote>
            ) : (
                <>
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Signed up</TableHead>
                                <TableHead>Bought</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {visible.map((r) => (
                                <TableRow key={r.joinedAt}>
                                    <TableCell className="tabular-nums">
                                        {formatDateTime(r.joinedAt)}
                                    </TableCell>
                                    <TableCell>
                                        {r.purchased ? "Yes" : "Not yet"}
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                    {footer}
                </>
            )}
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
    return (
        <div className="space-y-8">
            <CodeSection affiliate={me.data} />
            <EarningsSection />
            <ReferralsSection />
        </div>
    );
}
