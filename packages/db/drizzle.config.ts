import { defineConfig } from "drizzle-kit";

const url = process.env.DATABASE_URL;

export default defineConfig({
    dialect: "postgresql",
    schema: "./src/schema/index.ts",
    out: "./drizzle",
    // `generate` needs no database; `migrate` refuses to run without one.
    ...(url ? { dbCredentials: { url } } : {}),
});
