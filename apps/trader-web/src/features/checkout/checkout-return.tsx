import {
    errorMessage,
    getPaymentQueryOptions,
    problemOf,
} from "@propfirmcore/api-client";
import {
    Alert,
    AlertDescription,
    AlertTitle,
} from "@propfirmcore/ui/components/alert";
import { buttonVariants } from "@propfirmcore/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CircleCheck, CircleX, Clock, ShieldAlert } from "lucide-react";

const settled = new Set([
    "paid",
    "failed",
    "canceled",
    "refunded",
    "charged_back",
]);

/** Where Stripe sends the trader back: polls the payment until it settles. */
export function CheckoutReturn({ paymentId }: { paymentId: string }) {
    const payment = useQuery({
        ...getPaymentQueryOptions({ path: { id: paymentId } }),
        // A missing payment stays missing; a network blip gets retried.
        retry: (n, error) => n < 3 && (problemOf(error)?.status ?? 500) >= 500,
        refetchInterval: (q) =>
            settled.has(q.state.data?.status ?? "") ? false : 2000,
    });

    if (payment.isError) {
        return (
            <Alert data-testid="checkout-return-error" variant="destructive">
                <CircleX aria-hidden />
                <AlertTitle>We could not find this payment</AlertTitle>
                <AlertDescription>
                    {errorMessage(payment.error, "Payment not found")}
                </AlertDescription>
            </Alert>
        );
    }
    if (!payment.data) {
        return (
            <p
                className="text-muted-foreground text-sm"
                data-testid="checkout-return-loading"
            >
                Loading the payment…
            </p>
        );
    }
    const { status } = payment.data;
    const accountId = payment.data?.tradingAccountId;

    return (
        <div
            aria-live="polite"
            className="max-w-xl space-y-4"
            data-status={status}
            data-testid="checkout-return"
        >
            {status === "pending" ? (
                <Alert>
                    <Clock aria-hidden />
                    <AlertTitle>Waiting for your payment</AlertTitle>
                    <AlertDescription>
                        This page updates by itself once the payment confirms.
                        If you left checkout without paying, the payment is
                        canceled when the checkout expires, in about 30 minutes.
                    </AlertDescription>
                </Alert>
            ) : null}
            {status === "paid" ? (
                <Alert>
                    <CircleCheck aria-hidden />
                    <AlertTitle>Payment received</AlertTitle>
                    <AlertDescription>
                        Your trading account is open.
                    </AlertDescription>
                </Alert>
            ) : null}
            {status === "failed" || status === "canceled" ? (
                <Alert variant="destructive">
                    <CircleX aria-hidden />
                    <AlertTitle>The payment did not go through</AlertTitle>
                    <AlertDescription>
                        Nothing was charged. You can start again from the
                        products.
                    </AlertDescription>
                </Alert>
            ) : null}
            {status === "refunded" ||
            status === "disputed" ||
            status === "charged_back" ? (
                <Alert>
                    <ShieldAlert aria-hidden />
                    <AlertTitle>
                        {status === "refunded"
                            ? "This payment was refunded"
                            : "This payment is disputed"}
                    </AlertTitle>
                    <AlertDescription>
                        Contact support if this is unexpected.
                    </AlertDescription>
                </Alert>
            ) : null}
            <div className="flex gap-3">
                {status === "paid" && accountId ? (
                    <Link
                        className={buttonVariants()}
                        data-testid="checkout-return-account"
                        params={{ id: accountId }}
                        to="/trading-accounts/$id"
                    >
                        Go to your trading account
                    </Link>
                ) : null}
                <Link
                    className={buttonVariants({
                        variant: status === "paid" ? "outline" : "default",
                    })}
                    data-testid="checkout-return-products"
                    to="/"
                >
                    {status === "failed" || status === "canceled"
                        ? "Try again"
                        : "Back to products"}
                </Link>
            </div>
        </div>
    );
}
