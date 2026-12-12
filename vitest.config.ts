import { createRequire } from "node:module";
import { configDefaults, defineConfig } from "vitest/config";

const require = createRequire(import.meta.url);

// .claude/worktrees holds agent checkouts of this repo.
const exclude = [...configDefaults.exclude, "**/e2e/**", ".claude/**"];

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
                    globalSetup: [
                        require.resolve(
                            "@propfirmcore/test-utils/vitest-global-setup",
                        ),
                    ],
                },
            },
        ],
    },
});
