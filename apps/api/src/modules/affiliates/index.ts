import { asFunction } from "awilix";
import { makeAffiliates } from "./application/affiliates.service.ts";
import { makeAffiliatesAdmin } from "./application/affiliates-admin.service.ts";

export { applyCommission } from "./application/commission.ts";
export { markCommissionPaid } from "./application/mark-commission-paid.ts";
export { mountAffiliatesAdmin } from "./infrastructure/admin.routes.ts";
export { activeAffiliateByCode } from "./infrastructure/affiliates.repo.ts";
export { mountAffiliates } from "./infrastructure/affiliates.routes.ts";

export const affiliatesModule = {
    affiliates: asFunction(makeAffiliates).scoped(),
    affiliatesAdmin: asFunction(makeAffiliatesAdmin).scoped(),
};
