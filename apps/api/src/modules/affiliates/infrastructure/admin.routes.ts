import type { OpenAPIHono } from "@hono/zod-openapi";
import { createRoute } from "@hono/zod-openapi";
import {
    adjustmentBodySchema,
    affiliateAdminListSchema,
    affiliateAdminSchema,
    commissionEntryListSchema,
    commissionPayoutSchema,
} from "@propfirmcore/contracts/affiliates";
import { idParamSchema } from "@propfirmcore/contracts/shared";
import type { Context } from "hono";
import type { AppEnv } from "@/container.ts";
import { orProblem } from "@/shared/errors.ts";
import { httpDesc } from "@/shared/http.ts";
import { idempotencyHeaderSchema } from "@/shared/idempotency.ts";
import { tags } from "@/shared/openapi.ts";
import { createdAtListQuerySchema } from "@/shared/pagination.ts";
import { Problem, problem } from "@/shared/problem.ts";
import { roleOf } from "@/shared/session.ts";

async function actor(c: Context<AppEnv>) {
    const session = await c.var.scope.cradle.auth.api.getSession({
        headers: c.req.raw.headers,
    });
    if (!session) {
        throw new Problem(401);
    }
    return { id: session.user.id, role: roleOf(session.user) };
}

const viewResponse = {
    description: "The Affiliate after the change.",
    content: { "application/json": { schema: affiliateAdminSchema } },
};

const staffErrors = {
    401: problem(httpDesc.unauthorized),
    403: problem(httpDesc.forbidden),
    404: problem(httpDesc.notFound),
};

export function mountAffiliatesAdmin(app: OpenAPIHono<AppEnv>) {
    app.openapi(
        createRoute({
            method: "get",
            path: "/affiliates",
            operationId: "listAffiliates",
            summary: "List Affiliates",
            tags: [tags.affiliates],
            request: { query: createdAtListQuerySchema },
            responses: {
                200: {
                    description: "Affiliates with their ledger totals.",
                    content: {
                        "application/json": {
                            schema: affiliateAdminListSchema,
                        },
                    },
                },
                401: problem(httpDesc.unauthorized),
                403: problem(httpDesc.forbidden),
                422: problem(httpDesc.invalid),
            },
        }),
        async (c) => {
            const who = await actor(c);
            const { affiliatesAdmin } = c.var.scope.cradle;
            return c.json(
                orProblem(
                    await affiliatesAdmin.list(who, c.req.valid("query"))
                ),
                200
            );
        }
    );

    app.openapi(
        createRoute({
            method: "get",
            path: "/affiliates/{id}",
            operationId: "getAffiliate",
            summary: "Get an Affiliate",
            tags: [tags.affiliates],
            request: { params: idParamSchema },
            responses: {
                200: {
                    description: "The Affiliate with ledger totals.",
                    content: {
                        "application/json": { schema: affiliateAdminSchema },
                    },
                },
                ...staffErrors,
            },
        }),
        async (c) => {
            const who = await actor(c);
            const { id } = c.req.valid("param");
            return c.json(
                orProblem(
                    await c.var.scope.cradle.affiliatesAdmin.get(who, id)
                ),
                200
            );
        }
    );

    app.openapi(
        createRoute({
            method: "get",
            path: "/affiliates/{id}/entries",
            operationId: "listAffiliateEntries",
            summary: "List an Affiliate's Commission ledger",
            tags: [tags.affiliates],
            request: { params: idParamSchema, query: createdAtListQuerySchema },
            responses: {
                200: {
                    description: "Commissions, Clawbacks and Adjustments.",
                    content: {
                        "application/json": {
                            schema: commissionEntryListSchema,
                        },
                    },
                },
                ...staffErrors,
                422: problem(httpDesc.invalid),
            },
        }),
        async (c) => {
            const who = await actor(c);
            const { id } = c.req.valid("param");
            return c.json(
                orProblem(
                    await c.var.scope.cradle.affiliatesAdmin.entries(
                        who,
                        id,
                        c.req.valid("query")
                    )
                ),
                200
            );
        }
    );

    app.openapi(
        createRoute({
            method: "post",
            path: "/affiliates/{id}/adjustments",
            operationId: "createAffiliateAdjustment",
            summary: "Add an Adjustment",
            description:
                "A signed ledger entry with a note. Not on your own Affiliate.",
            tags: [tags.affiliates],
            request: {
                params: idParamSchema,
                headers: idempotencyHeaderSchema,
                body: {
                    content: {
                        "application/json": { schema: adjustmentBodySchema },
                    },
                    required: true,
                },
            },
            responses: {
                201: viewResponse,
                400: problem(httpDesc.badRequest),
                ...staffErrors,
                422: problem(httpDesc.invalid),
            },
        }),
        async (c) => {
            const who = await actor(c);
            const { id } = c.req.valid("param");
            return c.json(
                orProblem(
                    await c.var.scope.cradle.affiliatesAdmin.adjust(
                        who,
                        id,
                        c.req.valid("json")
                    )
                ),
                201
            );
        }
    );

    for (const [action, disabled] of [
        ["disable", true],
        ["enable", false],
    ] as const) {
        app.openapi(
            createRoute({
                method: "post",
                path: `/affiliates/{id}/${action}`,
                operationId: `${action}Affiliate`,
                summary: disabled
                    ? "Disable an Affiliate"
                    : "Enable an Affiliate",
                description: disabled
                    ? "Their code stops referring sign-ups and no new Commission accrues. The ledger stays."
                    : "Their code refers sign-ups again.",
                tags: [tags.affiliates],
                request: { params: idParamSchema },
                responses: { 200: viewResponse, ...staffErrors },
            }),
            async (c) => {
                const who = await actor(c);
                const { id } = c.req.valid("param");
                return c.json(
                    orProblem(
                        await c.var.scope.cradle.affiliatesAdmin.setDisabled(
                            who,
                            id,
                            disabled
                        )
                    ),
                    200
                );
            }
        );
    }

    app.openapi(
        createRoute({
            method: "post",
            path: "/affiliates/{id}/payouts",
            operationId: "createCommissionPayout",
            summary: "Mark an Affiliate's Payable paid",
            description:
                "Records that the whole positive Payable was sent by hand. 409 when nothing is payable.",
            tags: [tags.affiliates],
            request: {
                params: idParamSchema,
                headers: idempotencyHeaderSchema,
            },
            responses: {
                201: {
                    description: "The Commission payout.",
                    content: {
                        "application/json": { schema: commissionPayoutSchema },
                    },
                },
                400: problem(httpDesc.badRequest),
                ...staffErrors,
                409: problem("The Affiliate has nothing payable."),
            },
        }),
        async (c) => {
            const who = await actor(c);
            const { id } = c.req.valid("param");
            return c.json(
                orProblem(
                    await c.var.scope.cradle.affiliatesAdmin.pay(who, id)
                ),
                201
            );
        }
    );
}
