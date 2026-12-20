import { z } from "zod";
import { cursorPageSchema } from "#/shared/index.ts";

export const catalog = {
    user: ["list", "create", "ban", "set-role"],
    role: ["write"],
    payment: ["complete", "refund", "read", "list"],
    tradingAccount: ["read", "list", "fail", "pass", "resync", "reactivate"],
    payout: ["read", "list", "approve", "reject", "pay", "credentials"],
    firm: ["read", "write"],
    broker: ["credentials"],
    checkout: ["credentials"],
    kyc: ["write", "credentials"],
    affiliate: ["list", "adjust", "pay", "disable"],
} as const;

export type Resource = keyof typeof catalog;

export type Action<R extends Resource> = (typeof catalog)[R][number];

export type Permissions = { readonly [R in Resource]?: readonly Action<R>[] };

export const resources = Object.keys(catalog) as Resource[];

type PermissionsShape = {
    [R in Resource]: z.ZodOptional<
        z.ZodArray<z.ZodEnum<{ [A in Action<R>]: A }>>
    >;
};

export const permissionsSchema = z.strictObject(
    Object.fromEntries(
        resources.map((r) => [r, z.array(z.enum(catalog[r])).optional()])
    ) as unknown as PermissionsShape
);

export const roleNameSchema = z
    .string()
    // biome-ignore lint/style/useUnicodeRegex: Zod copies flags into the OpenAPI pattern as "/u"
    .regex(/^[a-z][a-z0-9-]{1,31}$/, "lowercase letters, digits, dashes");

export const roleSchema = z.object({
    /** CUID2; builtin Roles and Roles from before ids use their name. */
    id: z.string(),
    name: z.string(),
    builtin: z.boolean(),
    permissions: permissionsSchema,
    userCount: z.number().int(),
});

export const roleListSchema = cursorPageSchema(roleSchema);

export const createRoleBodySchema = z.object({
    name: roleNameSchema,
    permissions: permissionsSchema,
});

export const updateRoleBodySchema = z.object({
    permissions: permissionsSchema,
});

export type Role = z.infer<typeof roleSchema>;
