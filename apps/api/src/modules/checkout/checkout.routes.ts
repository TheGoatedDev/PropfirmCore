import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import { roleHasPermission } from "@propfirmcore/access/server";
import {
    buyProductBodySchema,
    checkoutStartedSchema,
    paymentCompletedSchema,
    paymentSchema,
} from "@propfirmcore/contracts/checkout";
import type { FirmConfig } from "@propfirmcore/contracts/firm";
import { idParamSchema } from "@propfirmcore/contracts/shared";
import type { Db } from "@propfirmcore/db";
import type { Auth } from "@/shared/auth.ts";
import { errorSchema, httpDesc } from "@/shared/http.ts";
import { tags } from "@/shared/openapi.ts";
import { roleOf } from "@/shared/session.ts";
import { getPayment, listPayments } from "./checkout.repo.ts";
import { getAdapter } from "./checkout-adapters.ts";
import { completePayment } from "./complete-payment.ts";
import { startCheckout } from "./start-checkout.ts";

type Deps = { db: Db; firm: FirmConfig; auth: Auth };

export function mountCheckout(app: OpenAPIHono, deps: Deps) {
    app.openapi(
        createRoute({
            method: "post",
            path: "/products/{id}/buy",
            tags: [tags.products],
            request: {
                params: idParamSchema,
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
                401: {
                    description: httpDesc.unauthorized,
                    content: { "application/json": { schema: errorSchema } },
                },
                400: {
                    description: httpDesc.badRequest,
                    content: { "application/json": { schema: errorSchema } },
                },
            },
        }),
        async (c) => {
            const session = await deps.auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) return c.json({ error: "unauthorized" }, 401);
            const { id } = c.req.valid("param");
            const { brokerId } = c.req.valid("json");
            const result = await startCheckout(deps.db, deps.firm, {
                userId: session.user.id,
                productId: id,
                brokerId,
            });
            if (!result.ok) {
                return c.json({ error: result.error }, 400);
            }
            return c.json(
                {
                    payment: result.payment ?? null,
                    tradingAccount: result.tradingAccount ?? null,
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
            tags: [tags.payments],
            request: { params: idParamSchema },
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
                400: {
                    description: httpDesc.badRequest,
                    content: { "application/json": { schema: errorSchema } },
                },
                401: {
                    description: httpDesc.unauthorized,
                    content: { "application/json": { schema: errorSchema } },
                },
                403: {
                    description: httpDesc.forbidden,
                    content: { "application/json": { schema: errorSchema } },
                },
            },
        }),
        async (c) => {
            const session = await deps.auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) return c.json({ error: "unauthorized" }, 401);
            if (
                !roleHasPermission(roleOf(session.user), "payment", "complete")
            ) {
                return c.json({ error: "forbidden" }, 403);
            }
            const { id } = c.req.valid("param");
            const adapter = getAdapter(deps.firm.checkout.provider);
            if (!adapter) return c.json({ error: "unknown provider" }, 400);
            const proof = await adapter.verify({ kind: "id", paymentId: id });
            if (!proof.ok) return c.json({ error: proof.reason }, 400);
            const result = await completePayment(
                deps.db,
                deps.firm,
                proof.paymentId,
            );
            if (!result.ok) return c.json({ error: result.error }, 400);
            return c.json(
                {
                    payment: result.payment,
                    tradingAccount: result.tradingAccount,
                },
                200,
            );
        },
    );

    app.openapi(
        createRoute({
            method: "get",
            path: "/payments",
            tags: [tags.payments],
            responses: {
                200: {
                    description:
                        "Payments you can see. Admins see every payment; traders see their own.",
                    content: {
                        "application/json": { schema: z.array(paymentSchema) },
                    },
                },
                401: {
                    description: httpDesc.unauthorized,
                    content: { "application/json": { schema: errorSchema } },
                },
            },
        }),
        async (c) => {
            const session = await deps.auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) return c.json({ error: "unauthorized" }, 401);
            const rows = await listPayments(
                deps.db,
                roleHasPermission(roleOf(session.user), "payment", "list")
                    ? undefined
                    : session.user.id,
            );
            return c.json(rows, 200);
        },
    );

    app.openapi(
        createRoute({
            method: "get",
            path: "/payments/{id}",
            tags: [tags.payments],
            request: { params: idParamSchema },
            responses: {
                200: {
                    description: "The payment.",
                    content: { "application/json": { schema: paymentSchema } },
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
            const { id } = c.req.valid("param");
            const payment = await getPayment(deps.db, id);
            if (!payment) return c.json({ error: "not found" }, 404);
            const role = roleOf(session.user);
            const own = payment.userId === session.user.id;
            if (!own && !roleHasPermission(role, "payment", "read")) {
                return c.json({ error: "forbidden" }, 403);
            }
            return c.json(payment, 200);
        },
    );

    app.post("/checkout/webhook/:provider", async (c) => {
        const provider = c.req.param("provider");
        const adapter = getAdapter(provider);
        if (!adapter) return c.json({ error: "not found" }, 404);
        const body = await c.req.text();
        const proof = await adapter.verify({
            kind: "webhook",
            headers: c.req.raw.headers,
            body,
        });
        if (!proof.ok) return c.json({ error: proof.reason }, 400);
        const result = await completePayment(
            deps.db,
            deps.firm,
            proof.paymentId,
        );
        if (!result.ok) return c.json({ error: result.error }, 400);
        return c.json({ ok: true, paymentId: proof.paymentId });
    });
}
