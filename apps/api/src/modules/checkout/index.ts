import { asFunction } from "awilix";
import { makeCheckout } from "./application/checkout.service.ts";

export type { Checkout } from "./application/checkout.service.ts";
export { mountCheckout } from "./infrastructure/checkout.routes.ts";

export const checkoutModule = {
    checkout: asFunction(makeCheckout).scoped(),
};
