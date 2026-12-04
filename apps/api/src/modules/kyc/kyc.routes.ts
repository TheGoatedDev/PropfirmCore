import { createRoute, type OpenAPIHono } from "@hono/zod-openapi";
import { roleHasPermission } from "@propfirmcore/access/server";
import { kycStatusSchema, setKycBodySchema } from "@propfirmcore/contracts/kyc";
import { idParamSchema } from "@propfirmcore/contracts/shared";
import type { Db } from "@propfirmcore/db";
import type { Auth } from "@/shared/auth.ts";
import { errorSchema, httpDesc } from "@/shared/http.ts";
import { tags } from "@/shared/openapi.ts";
import { roleOf } from "@/shared/session.ts";
import { setKycVerified } from "./kyc.ts";

type Deps = { db: Db; auth: Auth };

export function mountKyc(app: OpenAPIHono, deps: Deps) {
    app.openapi(
        createRoute({
            method: "post",
            path: "/users/{id}/kyc",
            tags: [tags.kyc],
            request: {
                params: idParamSchema,
                body: {
                    content: {
                        "application/json": { schema: setKycBodySchema },
                    },
                    required: true,
                },
            },
            responses: {
                200: {
                    description: "KYC flag on the User.",
                    content: {
                        "application/json": {
                            schema: kycStatusSchema,
                        },
                    },
                },
                401: {
                    description: httpDesc.unauthorized,
                    content: { "application/json": { schema: errorSchema } },
                },
                403: {
                    description: httpDesc.forbidden,
                    content: { "application/json": { schema: errorSchema } },
                },
                404: {
                    description: httpDesc.notFound,
                    content: { "application/json": { schema: errorSchema } },
                },
            },
        }),
        async (c) => {
            const session = await deps.auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) return c.json({ error: "unauthorized" }, 401);
            if (!roleHasPermission(roleOf(session.user), "kyc", "write")) {
                return c.json({ error: "forbidden" }, 403);
            }
            const { id } = c.req.valid("param");
            const { verified } = c.req.valid("json");
            const ok = await setKycVerified(deps.db, id, verified);
            if (!ok) return c.json({ error: "not found" }, 404);
            return c.json({ id, kycVerified: verified }, 200);
        },
    );
}
