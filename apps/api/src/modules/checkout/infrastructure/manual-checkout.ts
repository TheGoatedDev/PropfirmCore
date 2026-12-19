import { errAsync, okAsync } from "neverthrow";
import type { CheckoutAdapter } from "@/modules/checkout/domain/checkout.port.ts";

/** No processor: an admin completes payments, and a refund moves no money. */
export const manualAdapter: CheckoutAdapter = {
    create(req) {
        return Promise.resolve({ paymentId: req.paymentId, redirectUrl: null });
    },
    verify(input) {
        return okAsync({ paymentId: input.paymentId });
    },
    parseWebhook() {
        return errAsync({
            code: "not_found",
            detail: "manual has no webhook",
        });
    },
    refund() {
        return okAsync("done" as const);
    },
};
