import { z } from "zod";
import { kycGates } from "../firm/index.ts";
import { permissionsSchema } from "../roles/index.ts";

export const meSchema = z.object({
    id: z.string(),
    email: z.string(),
    role: z.string(),
    permissions: permissionsSchema,
    kycVerified: z.boolean(),
    kyc: z
        .object({
            enabled: z.boolean(),
            gate: z.enum(kycGates),
        })
        .nullable(),
});

export type Me = z.infer<typeof meSchema>;
