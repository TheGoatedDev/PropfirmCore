import { createEnv } from "@t3-oss/env-core";
import { z } from "zod";
import { logEnv } from "./log-env.ts";

export const env = createEnv({
    extends: [logEnv],
    server: {
        DATABASE_URL: z.string().min(1),
        NATS_URL: z.string().min(1),
        NATS_TOKEN: z.string().min(1),
        // How often the worker retries breach closes the bridge has not confirmed.
        CLOSE_RETRY_MS: z.coerce.number().int().positive().default(5000),
        BETTER_AUTH_SECRET: z.string().min(1),
        BETTER_AUTH_URL: z.url().default("http://localhost:3000"),
        PORT: z.coerce.number().default(3000),
        /** Comma-separated. Our own web apps; they get credentialed CORS. */
        CORS_ORIGINS: z
            .string()
            .default(
                "http://localhost:5173,http://localhost:5174,http://localhost:8081"
            )
            .transform((s) =>
                s
                    .split(",")
                    .map((o) => o.trim())
                    .filter(Boolean)
            )
            .pipe(z.array(z.url())),
        /** `true` only behind our own proxy (Caddy): then X-Forwarded-Host picks the Brand. */
        TRUST_PROXY: z
            .enum(["true", "false"])
            .default("false")
            .transform((v) => v === "true"),
        /** Public origin that serves /problems/<code>; defaults to BETTER_AUTH_URL. */
        PROBLEM_BASE_URL: z.url().optional(),
        /** Trader web origin: Stripe Checkout sends traders back to /checkout/return there. */
        TRADER_URL: z.url().default("http://localhost:5173"),
        /** Tests only: a stripe-mock base URL instead of api.stripe.com. */
        STRIPE_API_URL: z.url().optional(),
        /** smtp://user:pass@host:587 or smtps://…; unset disables payout destinations. */
        SMTP_URL: z.url().optional(),
        MAIL_FROM: z.string().min(3).default("no-reply@localhost"),
        /** 32 bytes, base64. Encrypts payout destinations and rail secrets. Back it up. */
        DATA_ENCRYPTION_KEY: z.string().min(1).optional(),
        FIRM_CONFIG_PATH: z.string().min(1).optional(),
        BOOTSTRAP_ADMIN_EMAIL: z.string().min(1).optional(),
        BOOTSTRAP_ADMIN_PASSWORD: z.string().min(1).optional(),
        /** Only on the public demo: allows `demo:reset` and shows the demo notice. */
        DEMO_RESET: z.literal("enabled").optional(),
    },
    runtimeEnv: process.env,
    emptyStringAsUndefined: true,
});
