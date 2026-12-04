import { createRoute, type OpenAPIHono } from "@hono/zod-openapi";
import { roleHasPermission } from "@propfirmcore/access/server";
import { idParamSchema } from "@propfirmcore/contracts/shared";
import {
    banUserBodySchema,
    createUserBodySchema,
    listUsersQuerySchema,
    setUserRoleBodySchema,
    userListSchema,
    userOutSchema,
} from "@propfirmcore/contracts/users";
import type { Db } from "@propfirmcore/db";
import type { Auth } from "@/shared/auth.ts";
import { errorSchema, httpDesc } from "@/shared/http.ts";
import { tags } from "@/shared/openapi.ts";
import { actorOf } from "@/shared/session.ts";
import { createListedUser } from "./create-listed-user.ts";
import { setUserBanned } from "./set-user-banned.ts";
import { setUserRole } from "./set-user-role.ts";
import { listUsers } from "./users.queries.ts";

type Deps = { db: Db; auth: Auth };

export function mountUsers(app: OpenAPIHono, deps: Deps) {
    app.openapi(
        createRoute({
            method: "get",
            path: "/users",
            tags: [tags.users],
            request: { query: listUsersQuerySchema },
            responses: {
                200: {
                    description: "Users you can see.",
                    content: {
                        "application/json": { schema: userListSchema },
                    },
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
            const who = actorOf(session.user);
            if (!roleHasPermission(who.role, "user", "list")) {
                return c.json({ error: "forbidden" }, 403);
            }
            const query = c.req.valid("query");
            const listed = await listUsers(deps.db, {
                who,
                page: query.page,
                pageSize: query.pageSize,
                q: query.q,
                sort: query.sort,
                order: query.order,
                role: query.role,
                banned:
                    query.banned === "true"
                        ? true
                        : query.banned === "false"
                          ? false
                          : undefined,
            });
            return c.json(listed, 200);
        },
    );

    app.openapi(
        createRoute({
            method: "post",
            path: "/users",
            tags: [tags.users],
            request: {
                body: {
                    content: {
                        "application/json": { schema: createUserBodySchema },
                    },
                    required: true,
                },
            },
            responses: {
                200: {
                    description: "The created User.",
                    content: {
                        "application/json": { schema: userOutSchema },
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
                409: {
                    description: httpDesc.exists,
                    content: { "application/json": { schema: errorSchema } },
                },
            },
        }),
        async (c) => {
            const session = await deps.auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) return c.json({ error: "unauthorized" }, 401);
            const body = c.req.valid("json");
            const result = await createListedUser(
                deps.db,
                deps.auth,
                actorOf(session.user),
                body,
            );
            if (result.status === "forbidden") {
                return c.json({ error: "forbidden" }, 403);
            }
            if (result.status === "badRequest") {
                return c.json({ error: "invalid" }, 400);
            }
            if (result.status === "exists") {
                return c.json({ error: "exists" }, 409);
            }
            return c.json(result.user, 200);
        },
    );

    app.openapi(
        createRoute({
            method: "post",
            path: "/users/{id}/ban",
            tags: [tags.users],
            request: {
                params: idParamSchema,
                body: {
                    content: {
                        "application/json": { schema: banUserBodySchema },
                    },
                    required: true,
                },
            },
            responses: {
                200: {
                    description: "The User ban flag.",
                    content: {
                        "application/json": { schema: userOutSchema },
                    },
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
                409: {
                    description: httpDesc.lastAdmin,
                    content: { "application/json": { schema: errorSchema } },
                },
            },
        }),
        async (c) => {
            const session = await deps.auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) return c.json({ error: "unauthorized" }, 401);
            const result = await setUserBanned(
                deps.db,
                actorOf(session.user),
                c.req.valid("param").id,
                c.req.valid("json").banned,
            );
            if (result.status === "forbidden") {
                return c.json({ error: "forbidden" }, 403);
            }
            if (result.status === "notFound") {
                return c.json({ error: "not found" }, 404);
            }
            if (result.status === "lastAdmin") {
                return c.json({ error: "last admin" }, 409);
            }
            return c.json(result.user, 200);
        },
    );

    app.openapi(
        createRoute({
            method: "post",
            path: "/users/{id}/role",
            tags: [tags.users],
            request: {
                params: idParamSchema,
                body: {
                    content: {
                        "application/json": { schema: setUserRoleBodySchema },
                    },
                    required: true,
                },
            },
            responses: {
                200: {
                    description: "The User Role.",
                    content: {
                        "application/json": { schema: userOutSchema },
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
                404: {
                    description: httpDesc.notFound,
                    content: { "application/json": { schema: errorSchema } },
                },
                409: {
                    description: httpDesc.lastAdmin,
                    content: { "application/json": { schema: errorSchema } },
                },
            },
        }),
        async (c) => {
            const session = await deps.auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) return c.json({ error: "unauthorized" }, 401);
            const result = await setUserRole(
                deps.db,
                actorOf(session.user),
                c.req.valid("param").id,
                c.req.valid("json").role,
            );
            if (result.status === "forbidden") {
                return c.json({ error: "forbidden" }, 403);
            }
            if (result.status === "notFound") {
                return c.json({ error: "not found" }, 404);
            }
            if (result.status === "lastAdmin") {
                return c.json({ error: "last admin" }, 409);
            }
            if (result.status === "badRequest") {
                return c.json({ error: "invalid" }, 400);
            }
            return c.json(result.user, 200);
        },
    );
}
