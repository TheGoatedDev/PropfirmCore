import { asFunction } from "awilix";
import { makeUsers } from "./application/users.service.ts";

export { mountUsers } from "./infrastructure/users.routes.ts";

export const usersModule = {
    users: asFunction(makeUsers).scoped(),
};
