import { configDefaults, defineConfig } from "vitest/config";

const exclude = [...configDefaults.exclude, "**/e2e/**"];

export default defineConfig({
    resolve: { tsconfigPaths: true },
    test: {
        passWithNoTests: true,
        coverage: {
            provider: "v8",
            reporter: ["text", "json-summary", "json"],
            reportOnFailure: true,
        },
        projects: [
            {
                extends: true,
                test: {
                    name: "unit",
                    env: { LOG_LEVEL: "silent" },
                    exclude: [...exclude, "**/*.int.test.ts"],
                },
            },
            {
                extends: true,
                test: {
                    name: "int",
                    include: ["**/*.int.test.ts"],
                    exclude,
                    fileParallelism: false,
                    globalSetup: ["./test/vitest-global-setup.ts"],
                },
            },
        ],
    },
});
