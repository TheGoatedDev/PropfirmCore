import { z } from "zod";
import { offsetPageSchema, sortSchema } from "../shared/index.ts";

export const listUsersQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(10),
    q: z.string().optional(),
    sort: sortSchema(["email", "createdAt"]).default("-createdAt"),
    role: z.string().min(1).optional(),
    banned: z.enum(["true", "false"]).optional(),
});

export const userOutSchema = z.object({
    id: z.string(),
    email: z.string(),
    name: z.string(),
    role: z.string(),
    banned: z.boolean(),
    createdAt: z.iso.datetime(),
});

export const userListSchema = offsetPageSchema(userOutSchema);

export const createUserBodySchema = z.object({
    email: z.email(),
    name: z.string().min(1),
    password: z.string().min(8),
    role: z.string().min(1),
});

export const setUserRoleBodySchema = z.object({ role: z.string().min(1) });

export type UserOut = z.infer<typeof userOutSchema>;
