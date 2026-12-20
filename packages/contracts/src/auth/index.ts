import { z } from "zod";
import { kycGates } from "#/firm/index.ts";
import { kycErrorEnum, kycProviderEnum, kycStatusEnum } from "#/kyc/index.ts";
import { permissionsSchema } from "#/roles/index.ts";

export const meSchema = z.object({
    id: z.string(),
    email: z.string(),
    role: z.string(),
    permissions: permissionsSchema,
    kycVerified: z.boolean(),
    kycStatus: kycStatusEnum,
    kycLastError: kycErrorEnum.nullable(),
    kyc: z
        .object({
            enabled: z.boolean(),
            gate: z.enum(kycGates),
            provider: kycProviderEnum,
        })
        .nullable(),
    /** The Firm's affiliates module is on. */
    affiliates: z.boolean(),
});

export type Me = z.infer<typeof meSchema>;

/** Body of Better Auth's POST /auth/sign-in/email, shared with the sign-in forms. */
export const signInBodySchema = z.object({
    email: z.email(),
    password: z.string().min(1),
});

/** Body of Better Auth's POST /auth/sign-up/email, shared with the sign-up form. */
export const signUpBodySchema = z.object({
    name: z.string().min(1),
    email: z.email(),
    password: z.string().min(1),
    /** A Referral code the visitor arrived with; ignored when it does not attribute. */
    referralCode: z.string().max(32).optional(),
});
