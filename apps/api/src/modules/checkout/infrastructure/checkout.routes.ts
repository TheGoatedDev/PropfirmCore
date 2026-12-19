import type { OpenAPIHono } from "@hono/zod-openapi";
import { createRoute } from "@hono/zod-openapi";
import { roleHasPermission } from "@propfirmcore/access/server";
import type { Payment, PaymentOut } from "@propfirmcore/contracts/checkout";
import {
    buyProductBodySchema,
    checkoutCredentialsViewSchema,
    checkoutStartedSchema,
    credentialProviders,
    paymentCompletedSchema,
    paymentListSchema,
    paymentOutSchema,
    paymentRefundedSchema,
    paymentWebhookParamSchema,
    paymentWebhookReceivedSchema,
} from "@propfirmcore/contracts/checkout";
import { stripeCredentialsSchema } from "@propfirmcore/contracts/firm";
import { idParamSchema, toMinor } from "@propfirmcore/contracts/shared";
import { tradingAccountToWire } from "@propfirmcore/contracts/trading-accounts";
import type { Context } from "hono";
import { z } from "zod";
import type { AppEnv } from "@/container.ts";
import { orProblem } from "@/shared/errors.ts";
import { httpDesc } from "@/shared/http.ts";
import { idempotencyHeaderSchema } from "@/shared/idempotency.ts";
import { tags } from "@/shared/openapi.ts";
import { createdAtListQuerySchema } from "@/shared/pagination.ts";
import { Problem, problem } from "@/shared/problem.ts";
import { roleOf } from "@/shared/session.ts";

/** Money on the wire is integer minor units with an upper-case ISO code. */
function paymentOut(p: Payment): PaymentOut {
    return {
        ...p,
        amount: toMinor(p.amount, p.currency),
        currency: p.currency.toUpperCase(),
        createdAt: p.createdAt.toISOString(),
    };
}

export function mountCheckout(app: OpenAPIHono<AppEnv>) {
    app.openapi(
        createRoute({
            method: "post",
            path: "/products/{id}/buy",
            operationId: "buyProduct",
            summary: "Buy a product",
            tags: [tags.products],
            request: {
                params: idParamSchema,
                headers: idempotencyHeaderSchema,
                body: {
                    content: {
                        "application/json": {
                            schema: buyProductBodySchema,
                        },
                    },
                    required: true,
                },
            },
            responses: {
                200: {
                    description:
                        "Checkout started. Follow redirectUrl if set; free products return a trading account immediately.",
                    content: {
                        "application/json": {
                            schema: checkoutStartedSchema,
                        },
                    },
                },
                401: problem(httpDesc.unauthorized),
                400: problem(httpDesc.badRequest),
                403: problem(httpDesc.forbidden),
                409: problem(httpDesc.stateConflict),
                422: problem(httpDesc.invalid),
                502: problem(
                    "The broker bridge or the checkout provider failed."
                ),
            },
        }),
        async (c) => {
            const { auth, checkout, firm } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            const { id } = c.req.valid("param");
            const { brokerId } = c.req.valid("json");
            const result = orProblem(
                await checkout.start({
                    userId: session.user.id,
                    productId: id,
                    brokerId,
                })
            );
            return c.json(
                {
                    payment: result.payment ? paymentOut(result.payment) : null,
                    tradingAccount: result.tradingAccount
                        ? tradingAccountToWire(
                              result.tradingAccount,
                              firm.checkout.currency
                          )
                        : null,
                    redirectUrl: result.redirectUrl ?? null,
                },
                200
            );
        }
    );

    app.openapi(
        createRoute({
            method: "post",
            path: "/payments/{id}/complete",
            operationId: "completePayment",
            summary: "Complete a payment",
            tags: [tags.payments],
            request: {
                params: idParamSchema,
                headers: idempotencyHeaderSchema,
            },
            responses: {
                200: {
                    description:
                        "Payment marked paid and a trading account opened.",
                    content: {
                        "application/json": {
                            schema: paymentCompletedSchema,
                        },
                    },
                },
                400: problem(httpDesc.badRequest),
                401: problem(httpDesc.unauthorized),
                403: problem(httpDesc.forbidden),
                404: problem(httpDesc.notFound),
                409: problem(httpDesc.stateConflict),
                422: problem(httpDesc.invalid),
                502: problem(httpDesc.bridgeFailed),
            },
        }),
        async (c) => {
            const { auth, firm, checkout } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            if (
                !roleHasPermission(roleOf(session.user), "payment", "complete")
            ) {
                throw new Problem(403);
            }
            const { id } = c.req.valid("param");
            const result = orProblem(await checkout.complete(id));
            return c.json(
                {
                    payment: paymentOut(result.payment),
                    tradingAccount: result.tradingAccount
                        ? tradingAccountToWire(
                              result.tradingAccount,
                              firm.checkout.currency
                          )
                        : null,
                },
                200
            );
        }
    );

    app.openapi(
        createRoute({
            method: "get",
            path: "/payments",
            operationId: "listPayments",
            summary: "List payments",
            tags: [tags.payments],
            request: { query: createdAtListQuerySchema },
            responses: {
                200: {
                    description:
                        "Payments you can see, by id. Admins see every payment; traders see their own.",
                    content: {
                        "application/json": { schema: paymentListSchema },
                    },
                },
                401: problem(httpDesc.unauthorized),
                422: problem(httpDesc.invalid),
            },
        }),
        async (c) => {
            const { auth, checkout } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            const page = await checkout.list(
                roleHasPermission(roleOf(session.user), "payment", "list")
                    ? undefined
                    : session.user.id,
                c.req.valid("query")
            );
            return c.json({ ...page, data: page.data.map(paymentOut) }, 200);
        }
    );

    app.openapi(
        createRoute({
            method: "get",
            path: "/payments/{id}",
            operationId: "getPayment",
            summary: "Get a payment",
            tags: [tags.payments],
            request: { params: idParamSchema },
            responses: {
                200: {
                    description: "The payment.",
                    content: {
                        "application/json": { schema: paymentOutSchema },
                    },
                },
                401: problem(httpDesc.unauthorized),
                404: problem(httpDesc.notFound),
            },
        }),
        async (c) => {
            const { auth, checkout } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            const { id } = c.req.valid("param");
            const payment = await checkout.get(id);
            if (!payment) {
                throw new Problem(404);
            }
            const role = roleOf(session.user);
            const own = payment.userId === session.user.id;
            if (!(own || roleHasPermission(role, "payment", "read"))) {
                throw new Problem(404);
            }
            return c.json(paymentOut(payment), 200);
        }
    );

    app.openapi(
        createRoute({
            method: "post",
            path: "/payment-webhooks/{provider}",
            operationId: "receivePaymentWebhook",
            summary: "Receive a checkout provider webhook",
            description:
                "Called by the checkout provider, not by clients. The body is the provider's own payload; its adapter verifies it before the payment completes.",
            tags: [tags.payments],
            request: { params: paymentWebhookParamSchema },
            responses: {
                200: {
                    description:
                        "Event applied, already applied, or not one the payment lifecycle acts on.",
                    content: {
                        "application/json": {
                            schema: paymentWebhookReceivedSchema,
                        },
                    },
                },
                400: problem(httpDesc.badRequest),
                401: problem(
                    "The provider's signature or proof did not verify."
                ),
                403: problem(httpDesc.forbidden),
                404: problem(httpDesc.notFound),
                409: problem(httpDesc.stateConflict),
                422: problem(httpDesc.invalid),
                502: problem(httpDesc.bridgeFailed),
            },
        }),
        async (c) => {
            const { checkout } = c.var.scope.cradle;
            const { provider } = c.req.valid("param");
            const result = orProblem(
                await checkout.webhook(
                    provider,
                    c.req.raw.headers,
                    await c.req.text()
                )
            );
            return c.json(
                { ok: true as const, paymentId: result?.payment.id ?? null },
                200
            );
        }
    );

    app.openapi(
        createRoute({
            method: "post",
            path: "/payments/{id}/refund",
            operationId: "refundPayment",
            summary: "Refund a payment",
            description:
                "Full refund of a paid payment whose trading account is still in evaluation and has no payouts. The account is failed when the refund lands: at once for manual payments, on the provider's webhook otherwise.",
            tags: [tags.payments],
            request: {
                params: idParamSchema,
                headers: idempotencyHeaderSchema,
            },
            responses: {
                200: {
                    description: "Refunded, or requested from the provider.",
                    content: {
                        "application/json": { schema: paymentRefundedSchema },
                    },
                },
                400: problem(httpDesc.badRequest),
                401: problem(httpDesc.unauthorized),
                403: problem(httpDesc.forbidden),
                404: problem(httpDesc.notFound),
                409: problem(httpDesc.stateConflict),
                422: problem(httpDesc.invalid),
                502: problem("The checkout provider refused the refund."),
            },
        }),
        async (c) => {
            const { auth, checkout } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            if (!roleHasPermission(roleOf(session.user), "payment", "refund")) {
                throw new Problem(403);
            }
            const { id } = c.req.valid("param");
            const result = orProblem(await checkout.refund(id));
            return c.json(
                {
                    payment: paymentOut(result.payment),
                    requested: result.requested,
                },
                200
            );
        }
    );

    async function credentialsGate(c: Context<AppEnv>) {
        const session = await c.var.scope.cradle.auth.api.getSession({
            headers: c.req.raw.headers,
        });
        if (!session) {
            throw new Problem(401);
        }
        if (
            !roleHasPermission(roleOf(session.user), "checkout", "credentials")
        ) {
            throw new Problem(403);
        }
    }
    const credentialsList = {
        description: "Each provider that takes keys, and whether they are set.",
        content: {
            "application/json": {
                schema: z.array(checkoutCredentialsViewSchema),
            },
        },
    };

    app.openapi(
        createRoute({
            method: "get",
            path: "/checkout/credentials",
            operationId: "listCheckoutCredentials",
            summary: "List checkout provider keys",
            description:
                "Whether each provider's keys are set, with the secret key's mode and last 4 characters. Never the keys.",
            tags: [tags.payments],
            responses: {
                200: credentialsList,
                401: problem(httpDesc.unauthorized),
                403: problem(httpDesc.forbidden),
            },
        }),
        async (c) => {
            await credentialsGate(c);
            return c.json(c.var.scope.cradle.checkout.credentials(), 200);
        }
    );

    app.openapi(
        createRoute({
            method: "put",
            path: "/checkout/credentials/{provider}",
            operationId: "replaceCheckoutCredentials",
            summary: "Set a checkout provider's keys",
            description:
                "Replaces the provider's secret key and webhook signing secret. Every API process uses them within moments.",
            tags: [tags.payments],
            request: {
                params: z.object({ provider: z.enum(credentialProviders) }),
                body: {
                    content: {
                        "application/json": { schema: stripeCredentialsSchema },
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
            const view = await c.var.scope.cradle.checkout.setCredentials(
                provider,
                c.req.valid("json")
            );
            return c.json(view, 200);
        }
    );
}
