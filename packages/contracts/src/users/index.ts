import { z } from "zod";

export const listUsersQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(10),
    q: z.string().optional(),
    sort: z.enum(["email", "createdAt"]).default("createdAt"),
    order: z.enum(["asc", "desc"]).default("desc"),
    role: z.string().min(1).optional(),
    banned: z.enum(["true", "false"]).optional(),
});

export const userOutSchema = z.object({
    id: z.string(),
    email: z.string(),
    name: z.string(),
    role: z.string(),
    banned: z.boolean(),
    createdAt: z.string(),
});

export const userListSchema = z.object({
    items: z.array(userOutSchema),
    total: z.number().int(),
});

export const createUserBodySchema = z.object({
    email: z.email(),
    name: z.string().min(1),
    password: z.string().min(8),
    role: z.string().min(1),
});

export const banUserBodySchema = z.object({ banned: z.boolean() });

export const setUserRoleBodySchema = z.object({ role: z.string().min(1) });

export type UserOut = z.infer<typeof userOutSchema>;
