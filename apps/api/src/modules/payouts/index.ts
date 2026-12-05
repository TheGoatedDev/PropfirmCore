import { asFunction } from "awilix";
import { makePayouts } from "./application/payouts.service.ts";

export { fillsFrozenForAccount } from "./application/fills-frozen.ts";
export type { Payouts } from "./application/payouts.service.ts";
export { mountPayouts } from "./infrastructure/payouts.routes.ts";

export const payoutsModule = {
    payouts: asFunction(makePayouts).scoped(),
};
