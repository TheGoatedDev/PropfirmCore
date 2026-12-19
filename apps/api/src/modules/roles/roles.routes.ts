import type { OpenAPIHono, z } from "@hono/zod-openapi";
import { createRoute } from "@hono/zod-openapi";
import type { RoleOut } from "@propfirmcore/access/server";
import type { Role } from "@propfirmcore/contracts/roles";
import {
    createRoleBodySchema,
    roleListSchema,
    roleSchema,
    updateRoleBodySchema,
} from "@propfirmcore/contracts/roles";
import { idParamSchema } from "@propfirmcore/contracts/shared";
import { event } from "@propfirmcore/telemetry";
import type { Context } from "hono";
import type { AppEnv } from "@/container.ts";
import { orProblem } from "@/shared/errors.ts";
import { httpDesc, locationHeader, v1Path } from "@/shared/http.ts";
import { tags } from "@/shared/openapi.ts";
import { cursorQuerySchema, pageOf } from "@/shared/pagination.ts";
import { Problem, problem } from "@/shared/problem.ts";
import { actorOf } from "@/shared/session.ts";

// Permissions arrays are readonly in @propfirmcore/access; the wire shape is not.
const wire = (role: RoleOut) => role as Role;

const json = <T extends z.ZodType>(schema: T) => ({
    content: { "application/json": { schema } },
});
const err = problem;

export function mountRoles(app: OpenAPIHono<AppEnv>) {
    async function actor(c: Context<AppEnv>) {
        const session = await c.var.scope.cradle.auth.api.getSession({
            headers: c.req.raw.headers,
        });
        return session ? actorOf(session.user) : null;
    }

    app.openapi(
        createRoute({
            method: "get",
            path: "/roles",
            operationId: "listRoles",
            summary: "List Roles",
            tags: [tags.roles],
            request: { query: cursorQuerySchema },
            responses: {
                200: {
                    description: "Builtin and custom Roles. Any Staff.",
                    ...json(roleListSchema),
                },
                401: err(httpDesc.unauthorized),
                403: err(httpDesc.forbidden),
                422: err(httpDesc.invalid),
            },
        }),
        async (c) => {
            const { roles } = c.var.scope.cradle;
            const who = await actor(c);
            if (!who) {
                throw new Problem(401);
            }
            const list = orProblem(await roles.list(who)).map(wire);
            return c.json(
                pageOf(list, c.req.valid("query"), (r) => r.id),
                200
            );
        }
    );

    app.openapi(
        createRoute({
            method: "post",
            path: "/roles",
            operationId: "createRole",
            summary: "Create a Role",
            tags: [tags.roles],
            request: {
                body: { ...json(createRoleBodySchema), required: true },
            },
            responses: {
                201: {
                    description: "The created Role.",
                    headers: locationHeader,
                    ...json(roleSchema),
                },
                400: err(httpDesc.badRequest),
                401: err(httpDesc.unauthorized),
                403: err(httpDesc.roleForbidden),
                409: err(httpDesc.exists),
                422: problem(httpDesc.invalid),
            },
        }),
        async (c) => {
            const { roles } = c.var.scope.cradle;
            const who = await actor(c);
            if (!who) {
                throw new Problem(401);
            }
            const role = orProblem(
                await roles.create(who, c.req.valid("json"))
            );
            c.header("Location", v1Path(`/roles/${role.id}`));
            return c.json(wire(role), 201);
        }
    );

    app.openapi(
        createRoute({
            method: "get",
            path: "/roles/{id}",
            operationId: "getRole",
            summary: "Get a Role",
            tags: [tags.roles],
            request: { params: idParamSchema },
            responses: {
                200: { description: "The Role.", ...json(roleSchema) },
                401: err(httpDesc.unauthorized),
                403: err(httpDesc.forbidden),
                404: err(httpDesc.notFound),
            },
        }),
        async (c) => {
            const { roles } = c.var.scope.cradle;
            const who = await actor(c);
            if (!who) {
                throw new Problem(401);
            }
            const list = orProblem(await roles.list(who));
            event.set({ "app.role.id": c.req.valid("param").id });
            const role = list.find((r) => r.id === c.req.valid("param").id);
            if (!role) {
                throw new Problem(404);
            }
            return c.json(wire(role), 200);
        }
    );

    app.openapi(
        createRoute({
            method: "put",
            path: "/roles/{id}",
            operationId: "replaceRole",
            summary: "Replace a Role's Permissions",
            tags: [tags.roles],
            request: {
                params: idParamSchema,
                body: { ...json(updateRoleBodySchema), required: true },
            },
            responses: {
                200: { description: "The edited Role.", ...json(roleSchema) },
                400: err(httpDesc.badRequest),
                401: err(httpDesc.unauthorized),
                403: err(httpDesc.roleForbidden),
                404: err(httpDesc.notFound),
                422: problem(httpDesc.invalid),
            },
        }),
        async (c) => {
            const { roles } = c.var.scope.cradle;
            const who = await actor(c);
            if (!who) {
                throw new Problem(401);
            }
            const role = orProblem(
                await roles.update(
                    who,
                    c.req.valid("param").id,
                    c.req.valid("json")
                )
            );
            return c.json(wire(role), 200);
        }
    );

    app.openapi(
        createRoute({
            method: "delete",
            path: "/roles/{id}",
            operationId: "deleteRole",
            summary: "Delete a Role",
            tags: [tags.roles],
            request: { params: idParamSchema },
            responses: {
                204: { description: "Deleted." },
                401: err(httpDesc.unauthorized),
                403: err(httpDesc.roleForbidden),
                404: err(httpDesc.notFound),
                409: err(httpDesc.roleInUse),
            },
        }),
        async (c) => {
            const { roles } = c.var.scope.cradle;
            const who = await actor(c);
            if (!who) {
                throw new Problem(401);
            }
            orProblem(await roles.remove(who, c.req.valid("param").id));
            return c.body(null, 204);
        }
    );
}
