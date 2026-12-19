import type { OpenAPIHono } from "@hono/zod-openapi";
import { createRoute } from "@hono/zod-openapi";
import { roleHasPermission } from "@propfirmcore/access/server";
import { kycStatusSchema, setKycBodySchema } from "@propfirmcore/contracts/kyc";
import { idParamSchema } from "@propfirmcore/contracts/shared";
import type { AppEnv } from "@/container.ts";
import { orProblem } from "@/shared/errors.ts";
import { httpDesc } from "@/shared/http.ts";
import { tags } from "@/shared/openapi.ts";
import { Problem, problem } from "@/shared/problem.ts";
import { roleOf } from "@/shared/session.ts";

export function mountKyc(app: OpenAPIHono<AppEnv>) {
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
            const { auth, kyc } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            if (!roleHasPermission(roleOf(session.user), "kyc", "write")) {
                throw new Problem(403);
            }
            const { id } = c.req.valid("param");
            const { kycVerified } = c.req.valid("json");
            const kycStatus = orProblem(await kyc.setVerified(id, kycVerified));
            return c.json({ id, kycVerified, kycStatus }, 200);
        }
    );
}
