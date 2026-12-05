import { errAsync, okAsync } from "neverthrow";
import type { CheckoutAdapter } from "./checkout.port.ts";

export const manualAdapter: CheckoutAdapter = {
    async create(req) {
        return { paymentId: req.paymentId, redirectUrl: null };
    },
    verify(input) {
        if (input.kind === "id") {
            return okAsync({
                paymentId: input.paymentId,
                providerRef: "manual",
            });
        }
        return errAsync({
            code: "payment_not_verified",
            detail: "manual has no webhook",
        });
    },
};
