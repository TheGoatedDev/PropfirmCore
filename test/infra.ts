import { execFileSync } from "node:child_process";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { GenericContainer } from "testcontainers";

/** Override when a dev server already holds 3000. Int tests read the same var. */
export const apiPort = process.env.TEST_API_PORT ?? "3000";

export const testAppEnv = {
    NATS_TOKEN: "dev",
    BETTER_AUTH_SECRET: "change-me-to-a-long-random-string",
    BETTER_AUTH_URL: `http://localhost:${apiPort}`,
    PORT: apiPort,
    BOOTSTRAP_ADMIN_EMAIL: "admin@example.com",
    BOOTSTRAP_ADMIN_PASSWORD: "changeme",
};

export type Infra = {
    databaseUrl: string;
    natsUrl: string;
    stop: () => Promise<void>;
};

export async function startInfra(): Promise<Infra> {
    const pg = await new PostgreSqlContainer("postgres:17-alpine")
        .withUsername("propfirm")
        .withPassword("propfirm")
        .withDatabase("propfirm")
        .start();
    const nats = await new GenericContainer("nats:2-alpine")
        .withCommand(["-js", "-auth", "dev"])
        .withExposedPorts(4222)
        .start();
    return {
        databaseUrl: pg.getConnectionUri(),
        natsUrl: `nats://${nats.getHost()}:${nats.getMappedPort(4222)}`,
        async stop() {
            await Promise.all([pg.stop(), nats.stop()]);
        },
    };
}

/** Same path as a deploy: the API never migrates on its own. */
export function migrate(databaseUrl: string): void {
    execFileSync("pnpm", ["--filter", "@propfirmcore/db", "db:migrate"], {
        env: { ...process.env, DATABASE_URL: databaseUrl },
        stdio: "inherit",
    });
}
