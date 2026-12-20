import type { OpenAPIHono } from "@hono/zod-openapi";
import { createRoute, z } from "@hono/zod-openapi";
import { roleHasPermission } from "@propfirmcore/access/server";
import { payoutRailSchema } from "@propfirmcore/contracts/payouts";
import type { AppEnv } from "@/container.ts";
import {
    putRailSecret,
    railCredentialViews,
    railSecret,
} from "@/modules/payouts/infrastructure/rail-credentials.ts";
import {
    adapterOf,
    railSecretSchemas,
} from "@/modules/payouts/infrastructure/rails/index.ts";
import { toProblem } from "@/shared/errors.ts";
import { httpDesc } from "@/shared/http.ts";
import { tags } from "@/shared/openapi.ts";
import { Problem, problem } from "@/shared/problem.ts";
import { roleOf } from "@/shared/session.ts";

const railParamSchema = z.object({ rail: payoutRailSchema });

const credentialViewSchema = z.object({
    rail: payoutRailSchema,
    set: z.boolean(),
    last4: z.string().nullable(),
    updatedAt: z.iso.datetime(),
});

export function mountPayoutRails(app: OpenAPIHono<AppEnv>) {
    // Circle checks a webhook endpoint with HEAD before subscribing it;
    // Hono answers HEAD from the GET route.
    app.get("/payout-webhooks/:rail", (c) => c.body(null, 200));

    app.openapi(
        createRoute({
            method: "post",
            path: "/payout-webhooks/{rail}",
            operationId: "receivePayoutRailWebhook",
            summary: "Receive a payout rail callback",
            description:
                "Called by the rail, not by clients. Its adapter verifies the signature; the report then applies once, and only to the payout's current attempt.",
            tags: [tags.payouts],
            request: { params: railParamSchema },
            responses: {
                200: {
                    description:
                        "Applied, already applied, or not an event we act on.",
                    content: {
                        "application/json": {
                            schema: z.object({
                                ok: z.literal(true),
                                payoutId: z.string().nullable(),
                            }),
                        },
                    },
                },
                401: problem("The signature did not verify."),
                404: problem(httpDesc.notFound),
                422: problem(httpDesc.invalid),
            },
        }),
        async (c) => {
            const { db, dataKey, payouts } = c.var.scope.cradle;
            const { rail } = c.req.valid("param");
            const adapter = adapterOf(rail);
            const secret = adapter ? await railSecret(db, dataKey, rail) : null;
            if (!(adapter && secret)) {
                throw new Problem(404);
            }
            const parsed = await adapter.parseWebhook(
                c.req.raw.headers,
                await c.req.text(),
                secret
            );
            if (parsed.isErr()) {
                throw new Problem(
                    401,
                    "payment_not_verified",
                    "The signature did not verify."
                );
            }
            if (!parsed.value) {
                return c.json({ ok: true as const, payoutId: null }, 200);
            }
            const payout = await payouts.railReport(rail, parsed.value);
            return c.json(
                { ok: true as const, payoutId: payout?.id ?? null },
                200
            );
        }
    );

    app.openapi(
        createRoute({
            method: "get",
            path: "/payout-rails/credentials",
            operationId: "listPayoutRailCredentials",
            summary: "Which payout rails have credentials",
            description:
                "Never returns the secrets: only whether each is set and its last 4 characters.",
            tags: [tags.payouts],
            responses: {
                200: {
                    description: "One row per rail with credentials.",
                    content: {
                        "application/json": {
                            schema: z.object({
                                data: z.array(credentialViewSchema),
                            }),
                        },
                    },
                },
                401: problem(httpDesc.unauthorized),
                403: problem(httpDesc.forbidden),
            },
        }),
        async (c) => {
            const { auth, db, dataKey } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            if (
                !roleHasPermission(
                    roleOf(session.user),
                    "payout",
                    "credentials"
                )
            ) {
                throw new Problem(403);
            }
            return c.json(
                { data: await railCredentialViews(db, dataKey) },
                200
            );
        }
    );

    app.openapi(
        createRoute({
            method: "put",
            path: "/payout-rails/{rail}/credentials",
            operationId: "replacePayoutRailCredentials",
            summary: "Set a payout rail's credentials",
            description:
                "webhook: { signingSecret }. wise: { apiToken, profileId, webhookPublicKey }. usdc: { apiKey, entitySecret, walletId }. Stored encrypted with DATA_ENCRYPTION_KEY.",
            tags: [tags.payouts],
            request: {
                params: railParamSchema,
                body: {
                    content: {
                        "application/json": {
                            schema: z.record(z.string(), z.string().min(1)),
                        },
                    },
                    required: true,
                },
            },
            responses: {
                200: {
                    description: "Saved.",
                    content: {
                        "application/json": { schema: credentialViewSchema },
                    },
                },
                400: problem(httpDesc.badRequest),
                401: problem(httpDesc.unauthorized),
                403: problem(httpDesc.forbidden),
                422: problem(httpDesc.invalid),
                503: problem("DATA_ENCRYPTION_KEY is not set."),
            },
        }),
        async (c) => {
            const { auth, db, dataKey } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            if (
                !roleHasPermission(
                    roleOf(session.user),
                    "payout",
                    "credentials"
                )
            ) {
                throw new Problem(403);
            }
            if (!dataKey) {
                throw toProblem("destinations_unavailable");
            }
            const { rail } = c.req.valid("param");
            const parsed = railSecretSchemas[rail].safeParse(
                c.req.valid("json")
            );
            if (!parsed.success) {
                throw new Problem(
                    422,
                    "validation_failed",
                    "These are not this rail's credentials.",
                    parsed.error.issues.map((i) => ({
                        path: i.path.join("."),
                        message: i.message,
                    }))
                );
            }
            await putRailSecret(db, dataKey, rail, parsed.data);
            const view = (await railCredentialViews(db, dataKey)).find(
                (v) => v.rail === rail
            );
            if (!view) {
                throw new Problem(500);
            }
            return c.json(view, 200);
        }
    );
}
