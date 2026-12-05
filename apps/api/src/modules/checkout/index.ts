import { asFunction } from "awilix";
import { makeCheckout } from "./checkout.service.ts";

export { mountCheckout } from "./checkout.routes.ts";
export type { Checkout } from "./checkout.service.ts";

export const checkoutModule = {
    checkout: asFunction(makeCheckout).scoped(),
};
