import { defineConfig, devices } from "@playwright/test";
import {
    adminPort,
    adminUrl,
    apiPort,
    apiUrl,
    traderPort,
    traderUrl,
} from "@propfirmcore/test-utils/ports";

/**
 * Built apps behind a local stand-in for Caddy, as in production. BRAND_TTL_MS
 * 0: a brand an admin saves shows on the next page load.
 */
const webEnv = { API_PORT: apiPort, BRAND_TTL_MS: "0" };
const serveWeb = (app: string, port: string) =>
    `node --experimental-strip-types packages/test-utils/src/serve-web.ts ${app} ${port}`;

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
            command: serveWeb("trader-web", traderPort),
            url: traderUrl,
            env: webEnv,
            reuseExistingServer: false,
            timeout: 180_000,
        },
        {
            command: serveWeb("admin-web", adminPort),
            url: adminUrl,
            env: webEnv,
            reuseExistingServer: false,
            timeout: 180_000,
        },
    ],
});
