import { asFunction } from "awilix";
import { makeUsers } from "./users.service.ts";

export { mountUsers } from "./users.routes.ts";

export const usersModule = {
    users: asFunction(makeUsers).scoped(),
};
