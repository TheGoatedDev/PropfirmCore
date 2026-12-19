import type { OpenAPIHono } from "@hono/zod-openapi";
import { createRoute, z } from "@hono/zod-openapi";
import { roleHasPermission } from "@propfirmcore/access/server";
import {
    kycCredentialsViewSchema,
    kycKeysBodySchema,
    kycKeysSchemas,
    kycProviderParamSchema,
    kycSessionSchema,
    kycStatusSchema,
    setKycBodySchema,
} from "@propfirmcore/contracts/kyc";
import { idParamSchema } from "@propfirmcore/contracts/shared";
import type { Context } from "hono";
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

    app.openapi(
        createRoute({
            method: "post",
            path: "/me/kyc/session",
            operationId: "startKycSession",
            summary: "Start identity verification",
            description:
                "Opens, or resumes, a check with the Firm's KYC provider. The url is the provider's hosted page; it works once.",
            tags: [tags.kyc],
            responses: {
                200: {
                    description: "The provider's hosted page.",
                    content: {
                        "application/json": { schema: kycSessionSchema },
                    },
                },
                401: problem(httpDesc.unauthorized),
                409: problem(
                    "KYC is off, manual, already verified, rejected or being checked."
                ),
                502: problem("The provider could not start a check."),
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
            return c.json(orProblem(await kyc.start(session.user.id)), 200);
        }
    );

    app.openapi(
        createRoute({
            method: "post",
            path: "/kyc-webhooks/{provider}",
            operationId: "receiveKycWebhook",
            summary: "Receive a KYC provider webhook",
            description:
                "Called by the KYC provider, not by clients. The adapter verifies the signature; only ids, status and reason codes are kept.",
            tags: [tags.kyc],
            request: { params: kycProviderParamSchema },
            responses: {
                200: {
                    description:
                        "Event applied, or ignored (stale, unknown or not one KYC acts on).",
                    content: {
                        "application/json": {
                            schema: z.object({ ok: z.literal(true) }),
                        },
                    },
                },
                401: problem("The provider's signature did not verify."),
                404: problem(httpDesc.notFound),
            },
        }),
        async (c) => {
            const { kyc } = c.var.scope.cradle;
            const { provider } = c.req.valid("param");
            orProblem(
                await kyc.webhook(
                    provider,
                    c.req.raw.headers,
                    await c.req.text()
                )
            );
            return c.json({ ok: true as const }, 200);
        }
    );

    async function credentialsGate(c: Context<AppEnv>) {
        const session = await c.var.scope.cradle.auth.api.getSession({
            headers: c.req.raw.headers,
        });
        if (!session) {
            throw new Problem(401);
        }
        if (!roleHasPermission(roleOf(session.user), "kyc", "credentials")) {
            throw new Problem(403);
        }
    }
    const credentialsList = {
        description: "Each KYC provider, and whether its keys are set.",
        content: {
            "application/json": {
                schema: z.array(kycCredentialsViewSchema),
            },
        },
    };

    app.openapi(
        createRoute({
            method: "get",
            path: "/kyc/credentials",
            operationId: "listKycCredentials",
            summary: "List KYC provider keys",
            description:
                "Whether each provider's keys are set, with the mode and the last 4 characters of the main key. Never the keys.",
            tags: [tags.kyc],
            responses: {
                200: credentialsList,
                401: problem(httpDesc.unauthorized),
                403: problem(httpDesc.forbidden),
            },
        }),
        async (c) => {
            await credentialsGate(c);
            return c.json(c.var.scope.cradle.kyc.credentials(), 200);
        }
    );

    app.openapi(
        createRoute({
            method: "put",
            path: "/kyc/credentials/{provider}",
            operationId: "replaceKycCredentials",
            summary: "Set a KYC provider's keys",
            description:
                "Replaces the provider's keys. The body is that provider's key set. Every API process uses them within moments.",
            tags: [tags.kyc],
            request: {
                params: kycProviderParamSchema,
                body: {
                    content: {
                        "application/json": { schema: kycKeysBodySchema },
                    },
                    required: true,
                },
            },
            responses: {
                200: credentialsList,
                400: problem(httpDesc.badRequest),
                401: problem(httpDesc.unauthorized),
                403: problem(httpDesc.forbidden),
                422: problem(httpDesc.invalid),
            },
        }),
        async (c) => {
            await credentialsGate(c);
            const { provider } = c.req.valid("param");
            // The union passed; the body must be this provider's key set.
            const keys = kycKeysSchemas[provider].safeParse(
                c.req.valid("json")
            );
            if (!keys.success) {
                throw new Problem(
                    422,
                    "validation_failed",
                    `These are not ${provider} keys.`,
                    keys.error.issues.map((i) => ({
                        path: i.path.join("."),
                        message: i.message,
                    }))
                );
            }
            const view = await c.var.scope.cradle.kyc.setCredentials(
                provider,
                keys.data as never
            );
            return c.json(view, 200);
        }
    );
}
