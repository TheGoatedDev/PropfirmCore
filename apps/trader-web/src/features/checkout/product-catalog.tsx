import { zodResolver } from "@hookform/resolvers/zod";
import {
    buyProduct,
    byUrl,
    errorMessage,
    listProductsQueryOptions,
    problemOf,
} from "@propfirmcore/api-client";
import { buyProductBodySchema } from "@propfirmcore/contracts/checkout";
import {
    productFromWire,
    productViewSchema,
} from "@propfirmcore/contracts/firm";
import {
    Alert,
    AlertDescription,
    AlertTitle,
} from "@propfirmcore/ui/components/alert";
import { Button } from "@propfirmcore/ui/components/button";
import {
    Card,
    CardContent,
    CardHeader,
    CardTitle,
} from "@propfirmcore/ui/components/card";
import { Form, FormField } from "@propfirmcore/ui/components/form";
import { formatAmount, formatPercent } from "@propfirmcore/ui/lib/format";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Clock } from "lucide-react";
import { useCallback, useState } from "react";
import type { ControllerRenderProps } from "react-hook-form";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { KycNotice } from "@/features/kyc/kyc-banner.tsx";
import { useLiveMe } from "@/features/kyc/use-me.ts";
import { useUi } from "@/hooks/use-ui.ts";
import { idempotent } from "@/lib/api.ts";

interface Product {
    brokers: { id: string; name: string }[];
    id: string;
    name: string;
    payout?: { split: number };
    phases: {
        name: string;
        balance: number;
        fee?: number;
        ruleset: {
            profitTarget: number;
            maxDrawdown: number;
            dailyDrawdown: number;
            minTradingDays: number;
        };
    }[];
}

// The terms a trader weighs before buying, from the first phase.
function productTerms(p: Product): [string, string][] {
    const [first] = p.phases;
    if (!first) {
        return [];
    }
    const terms: [string, string][] = [
        ["Fee", first.fee === undefined ? "—" : formatAmount(first.fee)],
        ["Balance", formatAmount(first.balance)],
        ["Profit target", formatPercent(first.ruleset.profitTarget)],
        ["Max drawdown", formatPercent(first.ruleset.maxDrawdown)],
        ["Daily drawdown", formatPercent(first.ruleset.dailyDrawdown)],
        ["Min trading days", String(first.ruleset.minTradingDays)],
    ];
    if (p.payout) {
        terms.push(["Payout split", formatPercent(p.payout.split)]);
    }
    return terms;
}

// Parsing fills the schema defaults; phase money becomes major units.
function toProducts(data: { data: unknown[] }) {
    return productViewSchema
        .array()
        .parse(data.data)
        .map((p) => productFromWire(p, p.currency));
}

export function ProductCatalog() {
    const setError = useUi((s) => s.setError);
    const me = useLiveMe();
    const qc = useQueryClient();
    const [paymentId, setPaymentId] = useState<string | null>(null);

    const products = useQuery({
        ...listProductsQueryOptions(),
        select: toProducts,
    });

    const buy = useMutation({
        mutationFn: async (input: { id: string; brokerId: string }) =>
            buyProduct({
                path: { id: input.id },
                headers: idempotent(),
                body: { brokerId: input.brokerId },
            }),
        onSuccess: async (data) => {
            // A card provider takes the trader to its hosted checkout.
            if (data?.redirectUrl) {
                window.location.assign(data.redirectUrl);
                return;
            }
            if (data && "payment" in data && data.payment?.id) {
                setPaymentId(data.payment.id);
            }
            await qc.invalidateQueries({
                predicate: (q) =>
                    byUrl("/trading-accounts")(q) ||
                    byUrl("/users/:id/trading-accounts")(q),
            });
        },
        onError: (error) => setError(errorMessage(error, "Buy failed")),
    });
    const { mutate } = buy;
    const handleBuy = useCallback(
        (id: string, brokerId: string) => {
            setError(null);
            mutate({ id, brokerId });
        },
        [setError, mutate]
    );

    return (
        <section>
            <h2
                className="mb-3 text-base font-medium"
                data-testid="products-heading"
            >
                Products
            </h2>
            {problemOf(buy.error)?.code === "kyc_required" ? (
                <div className="mb-3">
                    <KycNotice
                        me={me}
                        testId="kyc-inline"
                        title="Verify your identity to buy a funded account"
                    />
                </div>
            ) : null}
            {paymentId ? (
                <Alert className="mb-3">
                    <Clock aria-hidden />
                    <AlertTitle>Payment pending</AlertTitle>
                    <AlertDescription>
                        <span data-testid="payment-id">
                            Payment ID: {paymentId}
                        </span>{" "}
                        <Link
                            className="underline"
                            data-testid="payment-status-link"
                            search={{ payment: paymentId }}
                            to="/checkout/return"
                        >
                            Follow this payment
                        </Link>
                    </AlertDescription>
                </Alert>
            ) : null}
            <div className="space-y-3">
                {(products.data ?? []).map((p) => (
                    <Card key={p.id}>
                        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
                            <div className="min-w-0 space-y-1">
                                <CardTitle>{p.name}</CardTitle>
                                <p className="text-muted-foreground text-sm">
                                    {p.phases.map((ph) => ph.name).join(" → ")}
                                </p>
                            </div>
                            <BuyForm
                                brokers={p.brokers}
                                onBuy={handleBuy}
                                productId={p.id}
                            />
                        </CardHeader>
                        <CardContent>
                            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm tabular-nums sm:grid-cols-4 xl:grid-cols-7">
                                {productTerms(p).map(([k, v]) => (
                                    <div key={k}>
                                        <dt className="text-muted-foreground">
                                            {k}
                                        </dt>
                                        <dd className="font-medium">{v}</dd>
                                    </div>
                                ))}
                            </dl>
                        </CardContent>
                    </Card>
                ))}
            </div>
        </section>
    );
}

/** Pick a broker and buy: the API's buy body schema validates the choice. */
function BuyForm({
    productId,
    brokers,
    onBuy,
}: {
    productId: string;
    brokers: { id: string; name: string }[];
    onBuy: (productId: string, brokerId: string) => void;
}) {
    const form = useForm<z.infer<typeof buyProductBodySchema>>({
        resolver: zodResolver(buyProductBodySchema),
        defaultValues: { brokerId: brokers[0]?.id ?? "" },
    });
    const renderBroker = useCallback(
        ({
            field,
        }: {
            field: ControllerRenderProps<
                z.infer<typeof buyProductBodySchema>,
                "brokerId"
            >;
        }) => (
            <select
                aria-label="Broker"
                className="border-input focus-visible:border-ring focus-visible:ring-ring/50 dark:bg-input/30 h-8 rounded-lg border bg-transparent px-2.5 text-sm outline-none focus-visible:ring-3"
                {...field}
            >
                {brokers.map((b) => (
                    <option key={b.id} value={b.id}>
                        {b.name}
                    </option>
                ))}
            </select>
        ),
        [brokers]
    );
    return (
        <Form {...form}>
            <form
                className="flex items-center gap-2"
                noValidate
                onSubmit={form.handleSubmit((v) =>
                    onBuy(productId, v.brokerId)
                )}
            >
                <FormField
                    control={form.control}
                    name="brokerId"
                    render={renderBroker}
                />
                <Button data-testid={`product-buy-${productId}`} type="submit">
                    Buy
                </Button>
            </form>
        </Form>
    );
}
