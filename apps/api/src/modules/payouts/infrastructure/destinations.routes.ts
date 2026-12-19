import type { OpenAPIHono } from "@hono/zod-openapi";
import { createRoute } from "@hono/zod-openapi";
import {
    confirmDestinationBodySchema,
    createDestinationBodySchema,
    destinationListSchema,
    destinationOutSchema,
} from "@propfirmcore/contracts/payouts";
import { idParamSchema } from "@propfirmcore/contracts/shared";
import type { AppEnv } from "@/container.ts";
import { orProblem } from "@/shared/errors.ts";
import { httpDesc, locationHeader, v1Path } from "@/shared/http.ts";
import { tags } from "@/shared/openapi.ts";
import { Problem, problem } from "@/shared/problem.ts";

export function mountDestinations(app: OpenAPIHono<AppEnv>) {
    app.openapi(
        createRoute({
            method: "post",
            path: "/payout-destinations",
            operationId: "createPayoutDestination",
            summary: "Add a payout destination",
            description:
                "Saves a bank account or wallet, encrypted, and emails a confirmation link. It can take payouts once confirmed and past the firm's hold.",
            tags: [tags.payouts],
            request: {
                body: {
                    content: {
                        "application/json": {
                            schema: createDestinationBodySchema,
                        },
                    },
                    required: true,
                },
            },
            responses: {
                201: {
                    description: "Saved, unconfirmed. Check your email.",
                    headers: locationHeader,
                    content: {
                        "application/json": { schema: destinationOutSchema },
                    },
                },
                400: problem(httpDesc.badRequest),
                401: problem(httpDesc.unauthorized),
                422: problem(httpDesc.invalid),
                502: problem("The confirmation email could not be sent."),
                503: problem("Destinations are not set up on this server."),
            },
        }),
        async (c) => {
            const { auth, destinations } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            const out = orProblem(
                await destinations.create(session.user, c.req.valid("json"))
            );
            c.header("Location", v1Path(`/payout-destinations/${out.id}`));
            return c.json(out, 201);
        }
    );

    app.openapi(
        createRoute({
            method: "get",
            path: "/payout-destinations",
            operationId: "listPayoutDestinations",
            summary: "List your payout destinations",
            tags: [tags.payouts],
            responses: {
                200: {
                    description: "Your destinations, masked.",
                    content: {
                        "application/json": { schema: destinationListSchema },
                    },
                },
                401: problem(httpDesc.unauthorized),
            },
        }),
        async (c) => {
            const { auth, destinations } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            return c.json(
                { data: await destinations.list(session.user.id) },
                200
            );
        }
    );

    app.openapi(
        createRoute({
            method: "post",
            path: "/payout-destinations/confirm",
            operationId: "confirmPayoutDestination",
            summary: "Confirm a payout destination",
            description:
                "The token from the confirmation email. Needs no session: the email is the proof.",
            tags: [tags.payouts],
            request: {
                body: {
                    content: {
                        "application/json": {
                            schema: confirmDestinationBodySchema,
                        },
                    },
                    required: true,
                },
            },
            responses: {
                200: {
                    description:
                        "Confirmed. It can take payouts from usableAt.",
                    content: {
                        "application/json": { schema: destinationOutSchema },
                    },
                },
                400: problem(httpDesc.badRequest),
                404: problem("The link is invalid or has expired."),
                422: problem(httpDesc.invalid),
            },
        }),
        async (c) => {
            const { destinations } = c.var.scope.cradle;
            const { token } = c.req.valid("json");
            return c.json(orProblem(await destinations.confirm(token)), 200);
        }
    );

    app.openapi(
        createRoute({
            method: "delete",
            path: "/payout-destinations/{id}",
            operationId: "deletePayoutDestination",
            summary: "Remove a payout destination",
            description: "Payouts already requested keep their own copy.",
            tags: [tags.payouts],
            request: { params: idParamSchema },
            responses: {
                204: { description: "Removed." },
                401: problem(httpDesc.unauthorized),
                404: problem(httpDesc.notFound),
            },
        }),
        async (c) => {
            const { auth, destinations } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            orProblem(
                await destinations.remove(
                    session.user.id,
                    c.req.valid("param").id
                )
            );
            return c.body(null, 204);
        }
    );
}
