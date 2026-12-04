import { asFunction } from "awilix";
import { makeKyc } from "./kyc.service.ts";

export { mountKyc } from "./kyc.routes.ts";
export {
    kycBlocksCash,
    kycBlocksFundedEntry,
    kycBlocksInstantFunded,
    kycForMe,
    kycVerifiedOf,
} from "./kyc.ts";

export const kycModule = {
    kyc: asFunction(makeKyc).scoped(),
};
