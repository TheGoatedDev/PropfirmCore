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
