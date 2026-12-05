import { createRoute, type OpenAPIHono } from "@hono/zod-openapi";
import { roleHasPermission } from "@propfirmcore/access/server";
import {
    buyProductBodySchema,
    checkoutStartedSchema,
    type Payment,
    type PaymentOut,
    paymentCompletedSchema,
    paymentListSchema,
    paymentOutSchema,
    paymentWebhookParamSchema,
    paymentWebhookReceivedSchema,
} from "@propfirmcore/contracts/checkout";
import {
    createdAtListQuerySchema,
    idParamSchema,
    toMinor,
} from "@propfirmcore/contracts/shared";
import { tradingAccountToWire } from "@propfirmcore/contracts/trading-accounts";
import type { AppEnv } from "@/container.ts";
import { orProblem, toProblem } from "@/shared/errors.ts";
import { httpDesc } from "@/shared/http.ts";
import { idempotencyHeaderSchema } from "@/shared/idempotency.ts";
import { tags } from "@/shared/openapi.ts";
import { Problem, problem } from "@/shared/problem.ts";
import { roleOf } from "@/shared/session.ts";
import { getPayment, listPayments } from "./checkout.repo.ts";
import { getAdapter } from "./checkout-adapters.ts";
import { completePayment } from "./complete-payment.ts";
import { startCheckout } from "./start-checkout.ts";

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
                502: problem(httpDesc.bridgeFailed),
            },
        }),
        async (c) => {
            const { auth, db, firm } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) throw new Problem(401);
            const { id } = c.req.valid("param");
            const { brokerId } = c.req.valid("json");
            const result = orProblem(
                await startCheckout(db, firm, {
                    userId: session.user.id,
                    productId: id,
                    brokerId,
                }),
            );
            return c.json(
                {
                    payment: result.payment ? paymentOut(result.payment) : null,
                    tradingAccount: result.tradingAccount
                        ? tradingAccountToWire(
                              result.tradingAccount,
                              firm.checkout.currency,
                          )
                        : null,
                    redirectUrl: result.redirectUrl ?? null,
                },
                200,
            );
        },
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
            const { auth, firm, db } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) throw new Problem(401);
            if (
                !roleHasPermission(roleOf(session.user), "payment", "complete")
            ) {
                throw new Problem(403);
            }
            const { id } = c.req.valid("param");
            const adapter = getAdapter(firm.checkout.provider);
            if (!adapter) throw toProblem("unknown_provider");
            const result = orProblem(
                await adapter
                    .verify({ kind: "id", paymentId: id })
                    .andThen((proof) =>
                        completePayment(db, firm, proof.paymentId),
                    ),
            );
            return c.json(
                {
                    payment: paymentOut(result.payment),
                    tradingAccount: result.tradingAccount
                        ? tradingAccountToWire(
                              result.tradingAccount,
                              firm.checkout.currency,
                          )
                        : null,
                },
                200,
            );
        },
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
            const { auth, db } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) throw new Problem(401);
            const page = await listPayments(
                db,
                roleHasPermission(roleOf(session.user), "payment", "list")
                    ? undefined
                    : session.user.id,
                c.req.valid("query"),
            );
            return c.json({ ...page, data: page.data.map(paymentOut) }, 200);
        },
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
            const { auth, db } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) throw new Problem(401);
            const { id } = c.req.valid("param");
            const payment = await getPayment(db, id);
            if (!payment) throw new Problem(404);
            const role = roleOf(session.user);
            const own = payment.userId === session.user.id;
            if (!own && !roleHasPermission(role, "payment", "read")) {
                throw new Problem(404);
            }
            return c.json(paymentOut(payment), 200);
        },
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
                    description: "Payment marked paid.",
                    content: {
                        "application/json": {
                            schema: paymentWebhookReceivedSchema,
                        },
                    },
                },
                400: problem(httpDesc.badRequest),
                401: problem(
                    "The provider's signature or proof did not verify.",
                ),
                403: problem(httpDesc.forbidden),
                404: problem(httpDesc.notFound),
                409: problem(httpDesc.stateConflict),
                422: problem(httpDesc.invalid),
                502: problem(httpDesc.bridgeFailed),
            },
        }),
        async (c) => {
            const { db, firm } = c.var.scope.cradle;
            const { provider } = c.req.valid("param");
            const adapter = getAdapter(provider);
            if (!adapter) throw new Problem(404);
            const body = await c.req.text();
            const { payment } = orProblem(
                await adapter
                    .verify({
                        kind: "webhook",
                        headers: c.req.raw.headers,
                        body,
                    })
                    .andThen((proof) =>
                        completePayment(db, firm, proof.paymentId),
                    ),
            );
            return c.json({ ok: true as const, paymentId: payment.id }, 200);
        },
    );
}
