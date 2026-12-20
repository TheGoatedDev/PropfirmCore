import { execFileSync } from "node:child_process";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { GenericContainer } from "testcontainers";
import { adminUrl, apiPort, apiUrl, traderUrl } from "./ports.ts";

export { apiPort } from "./ports.ts";

export const testAppEnv = {
    NATS_TOKEN: "dev",
    BETTER_AUTH_SECRET: "change-me-to-a-long-random-string",
    BETTER_AUTH_URL: apiUrl,
    PORT: apiPort,
    CORS_ORIGINS: `${traderUrl},${adminUrl}`,
    TRADER_URL: traderUrl,
    // As behind Caddy: tests pick a Brand with X-Forwarded-Host.
    TRUST_PROXY: "true",
    BOOTSTRAP_ADMIN_EMAIL: "admin@example.com",
    BOOTSTRAP_ADMIN_PASSWORD: "changeme",
    // Specs expect the loopback broker; a shell or act run with .env loaded points at the mock one.
    FIRM_CONFIG_PATH: "@propfirmcore/config/firm.example.json",
    MAIL_FROM: "Firm <no-reply@example.com>",
    // Fixed 32-byte test key, base64. Never use it outside tests.
    DATA_ENCRYPTION_KEY: "dGVzdC1rZXktZm9yLXByb3BmaXJtY29yZS10ZXN0cyE=",
};

export interface Infra {
    databaseUrl: string;
    /** Mailpit HTTP API, to read what the API sent. */
    mailUrl: string;
    natsUrl: string;
    smtpUrl: string;
    stop: () => Promise<void>;
}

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
    const mail = await new GenericContainer("axllent/mailpit:v1.34.1")
        .withExposedPorts(1025, 8025)
        .start();
    return {
        databaseUrl: pg.getConnectionUri(),
        natsUrl: `nats://${nats.getHost()}:${nats.getMappedPort(4222)}`,
        smtpUrl: `smtp://${mail.getHost()}:${mail.getMappedPort(1025)}`,
        mailUrl: `http://${mail.getHost()}:${mail.getMappedPort(8025)}`,
        async stop() {
            await Promise.all([pg.stop(), nats.stop(), mail.stop()]);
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
