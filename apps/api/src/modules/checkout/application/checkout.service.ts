import { event } from "@propfirmcore/telemetry";
import type { Infra } from "@/container.ts";
import type { PaymentDone } from "@/modules/checkout/application/complete-payment.ts";
import { completePayment } from "@/modules/checkout/application/complete-payment.ts";
import { startCheckout } from "@/modules/checkout/application/start-checkout.ts";
import type { VerifyInput } from "@/modules/checkout/domain/checkout.port.ts";
import {
    getPayment,
    listPayments,
} from "@/modules/checkout/infrastructure/checkout.repo.ts";
import { getAdapter } from "@/modules/checkout/infrastructure/checkout-adapters.ts";
import type { CreatedAtQuery } from "@/shared/pagination.ts";

function done<T extends Partial<PaymentDone>>(result: T): T {
    event.set({
        "app.payment.id": result.payment?.id,
        "app.payment.status": result.payment?.status,
        "app.trading_account.id": result.tradingAccount?.id,
    });
    return result;
}

export function makeCheckout({
    db,
    firm,
    bridgeOf,
}: Pick<Infra, "db" | "firm" | "bridgeOf">) {
    return {
        start(input: { userId: string; productId: string; brokerId: string }) {
            event.set({
                "app.product.id": input.productId,
                "app.broker.id": input.brokerId,
            });
            return startCheckout(db, firm, bridgeOf, input).map(done);
        },
        /** Verify with the provider's adapter, then complete the payment. */
        complete(provider: string, input: VerifyInput) {
            event.set({ "app.checkout.provider": provider });
            return getAdapter(provider)
                ?.verify(input)
                .andThen((proof) =>
                    completePayment(db, firm, bridgeOf, proof.paymentId)
                )
                .map(done);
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
