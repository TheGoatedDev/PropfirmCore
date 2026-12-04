import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import { roleHasPermission } from "@propfirmcore/access/server";
import type { FirmConfig } from "@propfirmcore/config";
import type { Db } from "@propfirmcore/db";
import { payments } from "@propfirmcore/db";
import { eq } from "drizzle-orm";
import type { Auth } from "../auth/auth.ts";
import { errorSchema, httpDesc } from "../http/http-desc.ts";
import { tags } from "../http/openapi.ts";
import { roleOf } from "../http/session.ts";
import { getAdapter } from "./adapters.ts";
import { completePayment, startCheckout } from "./service.ts";

const paymentSchema = z.object({
    id: z.string(),
    userId: z.string(),
    productId: z.string(),
    amount: z.number(),
    currency: z.string(),
    provider: z.string(),
    providerRef: z.string().nullable(),
    status: z.enum(["pending", "paid", "failed", "canceled"]),
    brokerId: z.string(),
    tradingAccountId: z.string().nullable(),
});

type Deps = { db: Db; firm: FirmConfig; auth: Auth };

export function mountCheckout(app: OpenAPIHono, deps: Deps) {
    app.openapi(
        createRoute({
            method: "post",
            path: "/products/{id}/buy",
            tags: [tags.products],
            request: {
                params: z.object({ id: z.string().min(1) }),
                body: {
                    content: {
                        "application/json": {
                            schema: z.object({
                                brokerId: z.string().min(1),
                            }),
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
                            schema: z.object({
                                payment: paymentSchema.nullable(),
                                tradingAccount: z.unknown().nullable(),
                                redirectUrl: z.string().nullable(),
                            }),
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
            request: { params: z.object({ id: z.string().min(1) }) },
            responses: {
                200: {
                    description:
                        "Payment marked paid and a trading account opened.",
                    content: {
                        "application/json": {
                            schema: z.object({
                                payment: paymentSchema,
                                tradingAccount: z.unknown().nullable(),
                            }),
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
            const rows = roleHasPermission(
                roleOf(session.user),
                "payment",
                "list",
            )
                ? await deps.db.select().from(payments)
                : await deps.db
                      .select()
                      .from(payments)
                      .where(eq(payments.userId, session.user.id));
            return c.json(rows, 200);
        },
    );

    app.openapi(
        createRoute({
            method: "get",
            path: "/payments/{id}",
            tags: [tags.payments],
            request: { params: z.object({ id: z.string().min(1) }) },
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
            const rows = await deps.db
                .select()
                .from(payments)
                .where(eq(payments.id, id))
                .limit(1);
            if (!rows[0]) return c.json({ error: "not found" }, 404);
            const role = roleOf(session.user);
            const own = rows[0].userId === session.user.id;
            if (!own && !roleHasPermission(role, "payment", "read")) {
                return c.json({ error: "forbidden" }, 403);
            }
            return c.json(rows[0], 200);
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
