import {
    confirmPayoutDestination,
    errorMessage,
} from "@propfirmcore/api-client";
import { GuestBrand } from "@propfirmcore/ui/components/brand";
import { buttonVariants } from "@propfirmcore/ui/components/button";
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from "@propfirmcore/ui/components/card";
import { formatDateTime } from "@propfirmcore/ui/lib/format";
import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect } from "react";

/** The page behind the emailed link. The token is the proof; no session needed. */
export function ConfirmDestination({ token }: { token: string }) {
    const confirm = useMutation({
        mutationFn: () => confirmPayoutDestination({ body: { token } }),
    });
    const { mutate } = confirm;
    useEffect(() => mutate(), [mutate]);

    let title = "Confirming…";
    let body = "One moment.";
    if (confirm.isSuccess) {
        const d = confirm.data;
        title = "Destination confirmed";
        body =
            d.status === "held" && d.usableAt
                ? `${d.label} can take payouts from ${formatDateTime(d.usableAt)}.`
                : `${d.label} can take payouts now.`;
    } else if (confirm.isError) {
        title = "Link not valid";
        body = errorMessage(
            confirm.error,
            "This link is invalid or has expired."
        );
    }

    return (
        <div className="min-h-svh p-6">
            <GuestBrand>
                <Card>
                    <CardHeader>
                        <CardTitle data-testid="confirm-destination-title">
                            {title}
                        </CardTitle>
                        <CardDescription>{body}</CardDescription>
                    </CardHeader>
                    <CardContent>
                        <Link
                            className={buttonVariants({ variant: "outline" })}
                            to="/payout-destinations"
                        >
                            Payout destinations
                        </Link>
                    </CardContent>
                </Card>
            </GuestBrand>
        </div>
    );
}
