import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import {
    createRole,
    deleteRole,
    listRoles,
    type RoleOut,
    updateRole,
} from "@propfirmcore/access/server";
import {
    createRoleBodySchema,
    type Role,
    roleNameParamSchema,
    roleSchema,
    updateRoleBodySchema,
} from "@propfirmcore/contracts/roles";
import type { Db } from "@propfirmcore/db";
import type { Auth } from "@/shared/auth.ts";
import { errorSchema, httpDesc } from "@/shared/http.ts";
import { tags } from "@/shared/openapi.ts";
import { actorOf } from "@/shared/session.ts";

// Permissions arrays are readonly in @propfirmcore/access; the wire shape is not.
const wire = (role: RoleOut) => role as Role;

const json = <T extends z.ZodType>(schema: T) => ({
    content: { "application/json": { schema } },
});
const err = (description: string) => ({ description, ...json(errorSchema) });

type Deps = { db: Db; auth: Auth };

export function mountRoles(app: OpenAPIHono, deps: Deps) {
    async function actor(headers: Headers) {
        const session = await deps.auth.api.getSession({ headers });
        return session ? actorOf(session.user) : null;
    }

    app.openapi(
        createRoute({
            method: "get",
            path: "/roles",
            tags: [tags.roles],
            responses: {
                200: {
                    description: "Builtin and custom Roles. Any Staff.",
                    ...json(z.array(roleSchema)),
                },
                401: err(httpDesc.unauthorized),
                403: err(httpDesc.forbidden),
            },
        }),
        async (c) => {
            const who = await actor(c.req.raw.headers);
            if (!who) return c.json({ error: "unauthorized" }, 401);
            const result = await listRoles(deps.db, deps.auth, who);
            if (result.status === "forbidden") {
                return c.json({ error: "forbidden" }, 403);
            }
            return c.json(result.roles.map(wire), 200);
        },
    );

    app.openapi(
        createRoute({
            method: "post",
            path: "/roles",
            tags: [tags.roles],
            request: {
                body: { ...json(createRoleBodySchema), required: true },
            },
            responses: {
                200: { description: "The created Role.", ...json(roleSchema) },
                400: err(httpDesc.badRequest),
                401: err(httpDesc.unauthorized),
                403: err(httpDesc.roleForbidden),
                409: err(httpDesc.exists),
            },
        }),
        async (c) => {
            const who = await actor(c.req.raw.headers);
            if (!who) return c.json({ error: "unauthorized" }, 401);
            const result = await createRole(deps.db, who, c.req.valid("json"));
            if (result.status === "forbidden") {
                return c.json({ error: "forbidden" }, 403);
            }
            if (result.status === "exists") {
                return c.json({ error: "exists" }, 409);
            }
            return c.json(wire(result.role), 200);
        },
    );

    app.openapi(
        createRoute({
            method: "put",
            path: "/roles/{name}",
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
            },
        }),
        async (c) => {
            const who = await actor(c.req.raw.headers);
            if (!who) return c.json({ error: "unauthorized" }, 401);
            const result = await updateRole(
                deps.db,
                deps.auth,
                who,
                c.req.valid("param").name,
                c.req.valid("json"),
            );
            if (result.status === "forbidden") {
                return c.json({ error: "forbidden" }, 403);
            }
            if (result.status === "notFound") {
                return c.json({ error: "not found" }, 404);
            }
            return c.json(wire(result.role), 200);
        },
    );

    app.openapi(
        createRoute({
            method: "delete",
            path: "/roles/{name}",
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
            const who = await actor(c.req.raw.headers);
            if (!who) return c.json({ error: "unauthorized" }, 401);
            const result = await deleteRole(
                deps.db,
                deps.auth,
                who,
                c.req.valid("param").name,
            );
            if (result.status === "forbidden") {
                return c.json({ error: "forbidden" }, 403);
            }
            if (result.status === "notFound") {
                return c.json({ error: "not found" }, 404);
            }
            if (result.status === "inUse") {
                return c.json({ error: "role in use" }, 409);
            }
            return c.body(null, 204);
        },
    );
}
