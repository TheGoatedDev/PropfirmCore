import { createServerFn } from "@tanstack/react-start";

/** True on the public demo deployment (the API's `demo:reset` runs there). */
export const isDemo = createServerFn({ method: "GET" }).handler(
    () => process.env.DEMO_RESET === "enabled",
);
