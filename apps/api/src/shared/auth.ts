import { apiKey } from "@better-auth/api-key";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { createId } from "@paralleldrive/cuid2";
import { firmAccess } from "@propfirmcore/access/server";
import type { Db } from "@propfirmcore/db";
import { account, apikey, session, user, verification } from "@propfirmcore/db";
import { event } from "@propfirmcore/telemetry";
import { betterAuth } from "better-auth";
import { bearer, openAPI } from "better-auth/plugins";
import { roleOf } from "./session.ts";

export function createAuth(
    db: Db,
    opts: {
        secret: string;
        baseURL: string;
        trustedOrigins?: string[];
        /** The Affiliate a sign-up's `referralCode` names, if it attributes. */
        referrerOf?: (code: string) => Promise<string | null>;
    }
) {
    const { referrerOf } = opts;
    const auth = betterAuth({
        secret: opts.secret,
        baseURL: opts.baseURL,
        basePath: "/v1/auth",
        database: drizzleAdapter(db, {
            provider: "pg",
            schema: { user, session, account, verification, apikey },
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
                // Set only by the create hook below, never by the client.
                referredById: { type: "string", required: false, input: false },
                referredAt: { type: "date", required: false, input: false },
            },
        },
        databaseHooks: {
            user: {
                create: {
                    before: async (data, ctx) => {
                        const body = ctx?.body as
                            | { referralCode?: unknown }
                            | undefined;
                        const code = body?.referralCode;
                        if (!referrerOf || typeof code !== "string") {
                            return;
                        }
                        const affiliateId = await referrerOf(code);
                        event.set({ "app.referral.code_valid": !!affiliateId });
                        if (!affiliateId) {
                            return;
                        }
                        event.set({ "app.referral.affiliate_id": affiliateId });
                        return {
                            data: {
                                ...data,
                                referredById: affiliateId,
                                referredAt: new Date(),
                            },
                        };
                    },
                },
            },
        },
        trustedOrigins: opts.trustedOrigins ?? [],
        plugins: [
            firmAccess(),
            bearer(),
            openAPI({ disableDefaultReference: true }),
            // Broker Ingest keys: one per Broker, referenceId = Broker id.
            // Ingest is high volume, so no per-key rate limit here.
            apiKey({
                defaultPrefix: "pfc_ik_",
                rateLimit: { enabled: false },
                enableMetadata: false,
            }),
        ],
    });
    // Every route resolves its session here: put the actor on the wide event.
    const { getSession } = auth.api;
    auth.api.getSession = (async (...args: Parameters<typeof getSession>) => {
        const s = await getSession(...args);
        if (s && typeof s === "object" && "user" in s && s.user) {
            event.set({
                "user.id": s.user.id,
                "app.auth.method": "session",
                "app.user.role": roleOf(s.user),
                "app.user.created_at": new Date(s.user.createdAt).toISOString(),
            });
        }
        return s;
    }) as typeof getSession;
    return auth;
}

export type Auth = ReturnType<typeof createAuth>;
