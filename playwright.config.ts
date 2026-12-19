import { defineConfig, devices } from "@playwright/test";
import {
    adminPort,
    adminUrl,
    apiPort,
    apiUrl,
    traderPort,
    traderUrl,
} from "@propfirmcore/test-utils/ports";

/** The SPAs proxy /api to the test API, wherever it listens. */
const webEnv = { API_PORT: apiPort, BRAND_TTL_MS: "0" };

export default defineConfig({
    fullyParallel: false,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 2 : 0,
    workers: 1,
    reporter: process.env.CI
        ? [["github"], ["list"], ["junit", { outputFile: "reports/e2e.xml" }]]
        : "list",
    use: {
        trace: "on-first-retry",
        ...devices["Desktop Chrome"],
    },
    projects: [
        {
            name: "smoke",
            testDir: "./apps",
            testMatch: "*/e2e/smoke/**/*.spec.ts",
        },
        {
            name: "regression",
            testDir: "./apps",
            testMatch: "*/e2e/regression/**/*.spec.ts",
        },
    ],
    webServer: [
        {
            command:
                "node --experimental-strip-types packages/test-utils/src/start-api-worker.ts",
            url: `${apiUrl}/health`,
            reuseExistingServer: false,
            timeout: 120_000,
        },
        {
            command: "pnpm --filter @propfirmcore/trader-web dev",
            url: traderUrl,
            env: { ...webEnv, TRADER_WEB_PORT: traderPort },
            reuseExistingServer: false,
        },
        {
            command: "pnpm --filter @propfirmcore/admin-web dev",
            url: adminUrl,
            env: { ...webEnv, ADMIN_WEB_PORT: adminPort },
            reuseExistingServer: false,
        },
    ],
});
