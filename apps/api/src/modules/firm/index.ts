import { asFunction } from "awilix";
import { makeFirm } from "./firm.service.ts";

export {
    defaultFirmPath,
    ensureFirm,
    loadFirmFromPath,
    loadLiveFirm,
} from "./firm.repo.ts";
export { firmView, mountFirm } from "./firm.routes.ts";
export type { Firm } from "./firm.service.ts";

export const firmModule = {
    firmService: asFunction(makeFirm).scoped(),
};
