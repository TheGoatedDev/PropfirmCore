import { asFunction } from "awilix";
import { makeAffiliates } from "./application/affiliates.service.ts";

export { applyCommission } from "./application/commission.ts";
export { markCommissionPaid } from "./application/mark-commission-paid.ts";
export { activeAffiliateByCode } from "./infrastructure/affiliates.repo.ts";
export { mountAffiliates } from "./infrastructure/affiliates.routes.ts";

export const affiliatesModule = {
    affiliates: asFunction(makeAffiliates).scoped(),
};
