import { createRoute, type OpenAPIHono } from "@hono/zod-openapi";
import { roleHasPermission } from "@propfirmcore/access/server";
import { kycStatusSchema, setKycBodySchema } from "@propfirmcore/contracts/kyc";
import { idParamSchema } from "@propfirmcore/contracts/shared";
import type { Db } from "@propfirmcore/db";
import type { Auth } from "@/shared/auth.ts";
import { httpDesc } from "@/shared/http.ts";
import { tags } from "@/shared/openapi.ts";
import { Problem, problem } from "@/shared/problem.ts";
import { roleOf } from "@/shared/session.ts";
import { setKycVerified } from "./kyc.ts";

type Deps = { db: Db; auth: Auth };

export function mountKyc(app: OpenAPIHono, deps: Deps) {
    app.openapi(
        createRoute({
            method: "put",
            path: "/users/{id}/kyc",
            operationId: "replaceUserKyc",
            summary: "Set a User's KYC status",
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
                401: problem(httpDesc.unauthorized),
                403: problem(httpDesc.forbidden),
                404: problem(httpDesc.notFound),
                400: problem(httpDesc.badRequest),
                422: problem(httpDesc.invalid),
            },
        }),
        async (c) => {
            const session = await deps.auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) throw new Problem(401);
            if (!roleHasPermission(roleOf(session.user), "kyc", "write")) {
                throw new Problem(403);
            }
            const { id } = c.req.valid("param");
            const { verified } = c.req.valid("json");
            const ok = await setKycVerified(deps.db, id, verified);
            if (!ok) throw new Problem(404);
            return c.json({ id, kycVerified: verified }, 200);
        },
    );
}
