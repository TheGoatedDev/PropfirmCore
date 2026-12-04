import { z } from "zod";

export const setKycBodySchema = z.object({ verified: z.boolean() });

export const kycStatusSchema = z.object({
    id: z.string(),
    kycVerified: z.boolean(),
});
