import type { OpenAPIHono } from "@hono/zod-openapi";
import { createRoute } from "@hono/zod-openapi";
import { roleHasPermission } from "@propfirmcore/access/server";
import { brandViewSchema } from "@propfirmcore/contracts/brand";
import type { FirmConfig, FirmView } from "@propfirmcore/contracts/firm";
import {
    firmConfigWriteWireSchema,
    firmViewWireSchema,
    refineFirmConfig,
} from "@propfirmcore/contracts/firm";
import type { AppEnv } from "@/container.ts";
import type { BrokerSecrets } from "@/modules/brokers/index.ts";
import { brokerSecrets, brokerView } from "@/modules/brokers/index.ts";
import { orProblem } from "@/shared/errors.ts";
import {
    etagHeader,
    etagOf,
    ifMatchHeaderSchema,
    requireIfMatch,
} from "@/shared/etag.ts";
import { httpDesc } from "@/shared/http.ts";
import { tags } from "@/shared/openapi.ts";
import { Problem, problem } from "@/shared/problem.ts";
import { roleOf } from "@/shared/session.ts";

export function firmView(
    firm: FirmConfig,
    secrets: BrokerSecrets = brokerSecrets
): FirmView {
    return {
        ...firm,
        brokers: firm.brokers.map((b) => brokerView(b, secrets)),
    };
}

export function mountFirm(app: OpenAPIHono<AppEnv>) {
    app.openapi(
        createRoute({
            method: "get",
            path: "/firm/brand",
            operationId: "getFirmBrand",
            summary: "Get the Brand for this host",
            tags: [tags.firm],
            description:
                "Public, so signed-out pages can show it. The host picks the Brand; an unknown host gets the default. Only brand fields; no other Firm config.",
            responses: {
                200: {
                    description: "The Brand's name, logos, favicon and theme.",
                    headers: etagHeader,
                    content: {
                        "application/json": { schema: brandViewSchema },
                    },
                },
            },
        }),
        (c) => {
            const view = c.var.scope.cradle.firmService.brand();
            c.header("ETag", etagOf(view));
            c.header("Cache-Control", "no-cache");
            c.header("Vary", "Host, X-Forwarded-Host");
            return c.json(view, 200);
        }
    );

    app.openapi(
        createRoute({
            method: "get",
            path: "/firm",
            operationId: "getFirm",
            summary: "Get the live Firm config",
            tags: [tags.firm],
            responses: {
                200: {
                    description: "The live Firm config.",
                    headers: etagHeader,
                    content: {
                        "application/json": { schema: firmViewWireSchema },
                    },
                },
                401: problem(httpDesc.unauthorized),
                403: problem(httpDesc.forbidden),
            },
        }),
        async (c) => {
            const { auth, firmService } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            if (!roleHasPermission(roleOf(session.user), "firm", "read")) {
                throw new Problem(403);
            }
            const view = firmService.view();
            c.header("ETag", etagOf(view));
            return c.json(view, 200);
        }
    );

    app.openapi(
        createRoute({
            method: "put",
            path: "/firm",
            operationId: "replaceFirm",
            summary: "Replace the Firm config",
            tags: [tags.firm],
            description:
                "Send the ETag from GET /firm as If-Match, so a concurrent edit is not overwritten.",
            request: {
                headers: ifMatchHeaderSchema,
                body: {
                    content: {
                        "application/json": {
                            schema: firmConfigWriteWireSchema.superRefine(
                                refineFirmConfig
                            ),
                        },
                    },
                    required: true,
                },
            },
            responses: {
                200: {
                    description: "The live Firm config after replace.",
                    headers: etagHeader,
                    content: {
                        "application/json": { schema: firmViewWireSchema },
                    },
                },
                400: problem(httpDesc.badRequest),
                401: problem(httpDesc.unauthorized),
                403: problem(httpDesc.forbidden),
                409: problem(
                    "The id changed, or a product or broker still in use is missing."
                ),
                412: problem(httpDesc.preconditionFailed),
                422: problem(httpDesc.invalid),
                428: problem(httpDesc.preconditionRequired),
            },
        }),
        async (c) => {
            const { auth, firmService } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            if (!roleHasPermission(roleOf(session.user), "firm", "write")) {
                throw new Problem(403);
            }
            requireIfMatch(
                c.req.valid("header")["if-match"],
                etagOf(firmService.liveView())
            );
            const body = c.req.valid("json");
            const kyc = {
                ...body.modules.kyc,
                provider:
                    body.modules.kyc.provider ??
                    firmService.liveView().modules.kyc.provider,
            };
            const view = orProblem(
                await firmService.replace({
                    ...body,
                    name: body.name.trim(),
                    modules: { ...body.modules, kyc },
                })
            );
            c.header("ETag", etagOf(view));
            return c.json(view, 200);
        }
    );
}
