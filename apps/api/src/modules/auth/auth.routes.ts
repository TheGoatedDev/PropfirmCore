import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import { permissionsSchema } from "@propfirmcore/access";
import { permissionsFor } from "@propfirmcore/access/server";
import type { FirmConfig } from "@propfirmcore/config";
import type { Db } from "@propfirmcore/db";
import { kycForMe, kycVerifiedOf } from "@/modules/kyc/index.ts";
import type { Auth } from "@/shared/auth.ts";
import { errorSchema, httpDesc } from "@/shared/http.ts";
import { tags } from "@/shared/openapi.ts";
import { roleOf } from "@/shared/session.ts";

const meSchema = z.object({
    id: z.string(),
    email: z.string(),
    role: z.string(),
    permissions: permissionsSchema,
    kycVerified: z.boolean(),
    kyc: z
        .object({
            enabled: z.boolean(),
            gate: z.enum(["payout", "funded"]),
        })
        .nullable(),
});

type Deps = { auth: Auth; db: Db; firm: FirmConfig };

export function mountAuth(app: OpenAPIHono, deps: Deps) {
    app.openapi(
        createRoute({
            method: "get",
            path: "/auth/me",
            tags: [tags.authentication],
            responses: {
                200: {
                    description: "The signed-in user.",
                    content: { "application/json": { schema: meSchema } },
                },
                401: {
                    description: httpDesc.unauthorized,
                    content: {
                        "application/json": { schema: errorSchema },
                    },
                },
            },
        }),
        async (c) => {
            const session = await deps.auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) return c.json({ error: "unauthorized" }, 401);
            return c.json(
                {
                    id: session.user.id,
                    email: session.user.email,
                    role: roleOf(session.user),
                    // Readonly in @propfirmcore/access; the wire shape is not.
                    permissions: permissionsFor(
                        roleOf(session.user),
                    ) as z.infer<typeof permissionsSchema>,
                    kycVerified: await kycVerifiedOf(deps.db, session.user.id),
                    kyc: kycForMe(deps.firm),
                },
                200,
            );
        },
    );
    app.on(["POST", "GET"], "/auth/*", (c) => deps.auth.handler(c.req.raw));
}
