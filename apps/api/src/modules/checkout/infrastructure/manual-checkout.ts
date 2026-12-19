import { errAsync, okAsync } from "neverthrow";
import type { CheckoutAdapter } from "@/modules/checkout/domain/checkout.port.ts";

export const manualAdapter: CheckoutAdapter = {
    create(req) {
        return Promise.resolve({ paymentId: req.paymentId, redirectUrl: null });
    },
    verify(input) {
        if (input.kind === "id") {
            return okAsync({
                paymentId: input.paymentId,
                providerRef: "manual",
            });
        }
        return errAsync({
            code: "not_found",
            detail: "manual has no webhook",
        });
    },
};
