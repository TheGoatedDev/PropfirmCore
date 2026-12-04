import { asFunction } from "awilix";
import { makeRoles } from "./roles.service.ts";

export { mountRoles } from "./roles.routes.ts";

export const rolesModule = {
    roles: asFunction(makeRoles).scoped(),
};
