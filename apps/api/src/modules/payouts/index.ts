import { asFunction } from "awilix";
import { makePayouts } from "./payouts.service.ts";

export { fillsFrozenForAccount } from "./payout-rules.ts";
export { mountPayouts } from "./payouts.routes.ts";
export type { Payouts } from "./payouts.service.ts";

export const payoutsModule = {
    payouts: asFunction(makePayouts).scoped(),
};
