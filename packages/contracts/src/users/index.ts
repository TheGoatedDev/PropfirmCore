import { z } from "zod";
import { kycAdminViewSchema } from "#/kyc/index.ts";
import { offsetPageSchema } from "#/shared/index.ts";

export const userOutSchema = z
    .object({
        id: z.string(),
        email: z.string(),
        name: z.string(),
        role: z.string(),
        banned: z.boolean(),
        createdAt: z.iso.datetime(),
    })
    .extend(kycAdminViewSchema.shape);

export const userListSchema = offsetPageSchema(userOutSchema);

export const createUserBodySchema = z.object({
    email: z.email(),
    name: z.string().min(1),
    password: z.string().min(8),
    role: z.string().min(1),
});

export const setUserRoleBodySchema = z.object({ role: z.string().min(1) });

export type UserOut = z.infer<typeof userOutSchema>;
