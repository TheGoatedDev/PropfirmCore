import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { createId } from "@paralleldrive/cuid2";
import { firmAccess } from "@propfirmcore/access/server";
import type { Db } from "@propfirmcore/db";
import { account, session, user, verification } from "@propfirmcore/db";
import { betterAuth } from "better-auth";
import { bearer, openAPI } from "better-auth/plugins";

export function createAuth(db: Db, opts: { secret: string; baseURL: string }) {
    return betterAuth({
        secret: opts.secret,
        baseURL: opts.baseURL,
        basePath: "/v1/auth",
        database: drizzleAdapter(db, {
            provider: "pg",
            schema: { user, session, account, verification },
        }),
        advanced: { database: { generateId: () => createId() } },
        emailAndPassword: { enabled: true },
        user: {
            additionalFields: {
                kycVerified: {
                    type: "boolean",
                    required: false,
                    defaultValue: false,
                    input: false,
                },
            },
        },
        trustedOrigins: [
            "http://localhost",
            "http://localhost:3000",
            "http://localhost:5173",
            "http://localhost:5174",
            "http://localhost:8081",
        ],
        plugins: [
            firmAccess(),
            bearer(),
            openAPI({ disableDefaultReference: true }),
        ],
    });
}

export type Auth = ReturnType<typeof createAuth>;
