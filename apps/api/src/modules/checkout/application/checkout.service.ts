import type { CredentialProvider } from "@propfirmcore/contracts/checkout";
import type { StripeCredentials } from "@propfirmcore/contracts/firm";
import { event } from "@propfirmcore/telemetry";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import type { Infra } from "@/container.ts";
import type { PaymentDone } from "@/modules/checkout/application/apply-payment-event.ts";
import { applyPaymentEvent } from "@/modules/checkout/application/apply-payment-event.ts";
import { refundPayment } from "@/modules/checkout/application/refund-payment.ts";
import { startCheckout } from "@/modules/checkout/application/start-checkout.ts";
import {
    getPayment,
    listPayments,
} from "@/modules/checkout/infrastructure/checkout.repo.ts";
import { getAdapter } from "@/modules/checkout/infrastructure/checkout-adapters.ts";
import {
    credentialsView,
    loadCheckoutSecrets,
    putCheckoutCredentials,
} from "@/modules/checkout/infrastructure/checkout-credentials.ts";
import type { CreatedAtQuery } from "@/shared/pagination.ts";

function done<T extends Partial<PaymentDone>>(result: T): T {
    event.set({
        "app.payment.id": result.payment?.id,
        "app.payment.status": result.payment?.status,
        "app.trading_account.id": result.tradingAccount?.id ?? undefined,
    });
    return result;
}

export function makeCheckout({
    brand,
    db,
    firm,
    bridgeOf,
    host,
}: Pick<Infra, "brand" | "db" | "firm" | "bridgeOf" | "host">) {
    return {
        start(input: { userId: string; productId: string; brokerId: string }) {
            event.set({
                "app.product.id": input.productId,
                "app.broker.id": input.brokerId,
            });
            // Traders buy on the Brand's host and come back to it.
            return startCheckout(db, firm, bridgeOf, {
                ...input,
                brandId: brand.id,
                returnHost: host && brand.hosts.includes(host) ? host : null,
            }).map(done);
        },
        /** Admin Complete: the payment's provider must say it holds the money. */
        complete(paymentId: string) {
            event.set({ "app.payment.id": paymentId });
            return ResultAsync.fromSafePromise(getPayment(db, paymentId))
                .andThen((payment) =>
                    payment ? okAsync(payment) : errAsync("not_found" as const)
                )
                .andThen((payment) => {
                    event.set({ "app.checkout.provider": payment.provider });
                    const adapter = getAdapter(payment.provider);
                    if (!adapter) {
                        return errAsync("unknown_provider" as const);
                    }
                    return adapter
                        .verify({
                            paymentId: payment.id,
                            providerRef: payment.providerRef,
                        })
                        .mapErr((e) => e.code)
                        .andThen(() =>
                            applyPaymentEvent(db, firm, bridgeOf, {
                                paymentId: payment.id,
                                provider: payment.provider,
                                type: "paid",
                                strict: true,
                            })
                        );
                })
                .map(done);
        },
        /** A signed provider event; `null` when the provider's event is not ours to act on. */
        webhook(provider: string, headers: Headers, body: string) {
            event.set({ "app.checkout.provider": provider });
            const adapter = getAdapter(provider);
            if (!adapter) {
                return errAsync("not_found" as const);
            }
            return adapter
                .parseWebhook(headers, body)
                .mapErr((e) => e.code)
                .andThen((parsed) =>
                    parsed
                        ? applyPaymentEvent(db, firm, bridgeOf, {
                              ...parsed,
                              provider,
                          })
                              .map(done)
                              // Another deployment's payment on a shared account: not ours, no retries.
                              .orElse((e) =>
                                  e === "not_found"
                                      ? okAsync(null)
                                      : errAsync(e)
                              )
                        : okAsync(null)
                );
        },
        refund(paymentId: string) {
            return refundPayment(db, firm, bridgeOf, paymentId).map(done);
        },
        credentials() {
            return credentialsView();
        },
        /** This process uses the new keys at once; others on the NOTIFY. */
        async setCredentials(
            provider: CredentialProvider,
            keys: StripeCredentials
        ) {
            event.set({ "app.checkout.provider": provider });
            await putCheckoutCredentials(db, provider, keys);
            await loadCheckoutSecrets(db);
            return credentialsView();
        },
        async get(id: string) {
            event.set({ "app.payment.id": id });
            const payment = await getPayment(db, id);
            event.set({ "app.payment.status": payment?.status });
            return payment;
        },
        /** `userId` limits the list to one trader's payments. */
        async list(userId: string | undefined, query: CreatedAtQuery) {
            const page = await listPayments(db, userId, query);
            event.set({ "app.payment.count": page.data.length });
            return page;
        },
    };
}

export type Checkout = ReturnType<typeof makeCheckout>;
