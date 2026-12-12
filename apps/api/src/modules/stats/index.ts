import { asFunction } from "awilix";
import { makeStats } from "./stats.service.ts";

export { mountStats } from "./stats.routes.ts";
export type { Stats } from "./stats.service.ts";

export const statsModule = {
    stats: asFunction(makeStats).scoped(),
};
