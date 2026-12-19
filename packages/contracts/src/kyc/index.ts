import { z } from "zod";

/** Where a User is in KYC. `verified` and `rejected` change only by an admin. */
export const kycStatuses = [
    "none",
    "pending",
    "requires_input",
    "verified",
    "rejected",
] as const;

/** Our own reason codes; provider codes map onto these. Never provider free text. */
export const kycErrors = [
    "document_unreadable",
    "document_expired",
    "document_unsupported",
    "selfie_mismatch",
    "other",
] as const;

export const kycProviders = [
    "manual",
    "stripe",
    "sumsub",
    "veriff",
    "didit",
] as const;

export const kycStatusEnum = z.enum(kycStatuses);
export const kycErrorEnum = z.enum(kycErrors);
export const kycProviderEnum = z.enum(kycProviders);

/** What staff see of a User's KYC. Never document data. */
export const kycAdminViewSchema = z.object({
    kycStatus: kycStatusEnum,
    kycLastError: kycErrorEnum.nullable(),
    kycProvider: kycProviderEnum.nullable(),
    kycProviderRef: z.string().nullable(),
    /** Provider's admin page for this check, when it documents one. */
    kycDashboardUrl: z.url().nullable(),
});

export const setKycBodySchema = z.object({ kycVerified: z.boolean() });

export const kycStatusSchema = z.object({
    id: z.string(),
    kycVerified: z.boolean(),
    kycStatus: kycStatusEnum,
});

export type KycStatus = z.infer<typeof kycStatusEnum>;
export type KycError = z.infer<typeof kycErrorEnum>;
export type KycProvider = z.infer<typeof kycProviderEnum>;
export type KycAdminView = z.infer<typeof kycAdminViewSchema>;

/** Providers that take keys: every one but `manual`. */
export const kycCredentialProviders = [
    "stripe",
    "sumsub",
    "veriff",
    "didit",
] as const;
export type KycCredentialProvider = (typeof kycCredentialProviders)[number];

const secret = z.string().min(8).max(512);

export const kycKeysSchemas = {
    stripe: z
        .object({
            secretKey: z
                .string()
                // biome-ignore lint/style/useUnicodeRegex: Zod copies flags into the OpenAPI pattern as "/u"
                .regex(/^(?:sk|rk)_(?:test|live)_[A-Za-z0-9]+$/),
            // biome-ignore lint/style/useUnicodeRegex: Zod copies flags into the OpenAPI pattern as "/u"
            webhookSecret: z.string().regex(/^whsec_[A-Za-z0-9+/=]+$/),
        })
        .strict(),
    sumsub: z
        .object({
            appToken: secret,
            secretKey: secret,
            webhookSecret: secret,
            levelName: z.string().min(1).max(128),
        })
        .strict(),
    veriff: z
        .object({
            apiKey: secret,
            sharedSecret: secret,
            /** Per integration, e.g. https://api-eu.veriff.com */
            baseUrl: z.url({ protocol: /^https$/u }),
        })
        .strict(),
    didit: z
        .object({
            apiKey: secret,
            webhookSecret: secret,
            workflowId: z.uuid(),
        })
        .strict(),
} as const;

export type KycKeys = {
    [P in KycCredentialProvider]: z.infer<(typeof kycKeysSchemas)[P]>;
};

export const kycKeysBodySchema = z.union([
    kycKeysSchemas.stripe,
    kycKeysSchemas.sumsub,
    kycKeysSchemas.veriff,
    kycKeysSchemas.didit,
]);

/** What an Admin reads back: whether keys are set, never the keys. */
export const kycCredentialsViewSchema = z.object({
    provider: z.enum(kycCredentialProviders),
    set: z.boolean(),
    /** From the key's prefix where the provider marks it; else null. */
    mode: z.enum(["test", "live"]).nullable(),
    keyLast4: z.string().nullable(),
});
export type KycCredentialsView = z.infer<typeof kycCredentialsViewSchema>;

export const kycSessionSchema = z.object({
    /** The provider's hosted page. Single use: never store or log it. */
    url: z.url(),
});

export const kycProviderParamSchema = z.object({
    provider: z.enum(kycCredentialProviders),
});
