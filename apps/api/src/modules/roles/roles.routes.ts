import { createRoute, type OpenAPIHono, type z } from "@hono/zod-openapi";
import type { RoleOut } from "@propfirmcore/access/server";
import {
    createRoleBodySchema,
    type Role,
    roleListSchema,
    roleNameParamSchema,
    roleSchema,
    updateRoleBodySchema,
} from "@propfirmcore/contracts/roles";
import type { Context } from "hono";
import type { AppEnv } from "@/container.ts";
import { httpDesc, locationHeader, v1Path } from "@/shared/http.ts";
import { tags } from "@/shared/openapi.ts";
import { Problem, problem, serviceProblem } from "@/shared/problem.ts";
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
            responses: {
                200: {
                    description:
                        "Builtin and custom Roles, in one page. Any Staff.",
                    ...json(roleListSchema),
                },
                401: err(httpDesc.unauthorized),
                403: err(httpDesc.forbidden),
            },
        }),
        async (c) => {
            const { roles } = c.var.scope.cradle;
            const who = await actor(c);
            if (!who) throw new Problem(401);
            const result = await roles.list(who);
            if (result.status === "forbidden") {
                throw new Problem(403);
            }
            // shortcut: Roles are few, so one page; add limit and cursor if not.
            return c.json(
                { data: result.roles.map(wire), nextCursor: null },
                200,
            );
        },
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
            if (!who) throw new Problem(401);
            const result = await roles.create(who, c.req.valid("json"));
            if (result.status === "forbidden") {
                throw new Problem(403);
            }
            if (result.status === "exists") {
                throw serviceProblem("exists");
            }
            c.header("Location", v1Path(`/roles/${result.role.name}`));
            return c.json(wire(result.role), 201);
        },
    );

    app.openapi(
        createRoute({
            method: "get",
            path: "/roles/{name}",
            operationId: "getRole",
            summary: "Get a Role",
            tags: [tags.roles],
            request: { params: roleNameParamSchema },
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
            if (!who) throw new Problem(401);
            const result = await roles.list(who);
            if (result.status === "forbidden") throw new Problem(403);
            const role = result.roles.find(
                (r) => r.name === c.req.valid("param").name,
            );
            if (!role) throw new Problem(404);
            return c.json(wire(role), 200);
        },
    );

    app.openapi(
        createRoute({
            method: "put",
            path: "/roles/{name}",
            operationId: "replaceRole",
            summary: "Replace a Role's Permissions",
            tags: [tags.roles],
            request: {
                params: roleNameParamSchema,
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
            if (!who) throw new Problem(401);
            const result = await roles.update(
                who,
                c.req.valid("param").name,
                c.req.valid("json"),
            );
            if (result.status === "forbidden") {
                throw new Problem(403);
            }
            if (result.status === "notFound") {
                throw new Problem(404);
            }
            return c.json(wire(result.role), 200);
        },
    );

    app.openapi(
        createRoute({
            method: "delete",
            path: "/roles/{name}",
            operationId: "deleteRole",
            summary: "Delete a Role",
            tags: [tags.roles],
            request: { params: roleNameParamSchema },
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
            if (!who) throw new Problem(401);
            const result = await roles.remove(who, c.req.valid("param").name);
            if (result.status === "forbidden") {
                throw new Problem(403);
            }
            if (result.status === "notFound") {
                throw new Problem(404);
            }
            if (result.status === "inUse") {
                throw new Problem(409, "role_in_use", httpDesc.roleInUse);
            }
            return c.body(null, 204);
        },
    );
}
