import { createEnv } from "@t3-oss/env-core";
import { defineConfig } from "drizzle-kit";
import { z } from "zod";

const env = createEnv({
    server: { DATABASE_URL: z.string().min(1).optional() },
    runtimeEnv: process.env,
    emptyStringAsUndefined: true,
});
const url = env.DATABASE_URL;

export default defineConfig({
    dialect: "postgresql",
    schema: "./src/schema/index.ts",
    out: "./drizzle",
    // `generate` needs no database; `migrate` refuses to run without one.
    ...(url ? { dbCredentials: { url } } : {}),
});
