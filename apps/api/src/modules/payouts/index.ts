import { asFunction } from "awilix";
import { makeDestinations } from "./application/destinations.service.ts";
import { makePayouts } from "./application/payouts.service.ts";

export type { Destinations } from "./application/destinations.service.ts";
export { fillsFrozenForAccount } from "./application/fills-frozen.ts";
export type { Payouts } from "./application/payouts.service.ts";
export { sweepWithdrawing } from "./application/sweep-withdrawing.ts";
export { mountDestinations } from "./infrastructure/destinations.routes.ts";
export { mountPayoutRails } from "./infrastructure/payout-rails.routes.ts";
export { mountPayouts } from "./infrastructure/payouts.routes.ts";

export const payoutsModule = {
    payouts: asFunction(makePayouts).scoped(),
    destinations: asFunction(makeDestinations).scoped(),
};
