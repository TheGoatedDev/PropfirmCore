import type { OpenAPIHono } from "@hono/zod-openapi";
import { createRoute } from "@hono/zod-openapi";
import { roleHasPermission } from "@propfirmcore/access/server";
import { idParamSchema } from "@propfirmcore/contracts/shared";
import {
    createUserBodySchema,
    setUserRoleBodySchema,
    userListSchema,
    userOutSchema,
} from "@propfirmcore/contracts/users";
import { event } from "@propfirmcore/telemetry";
import type { AppEnv } from "@/container.ts";
import { listScope } from "@/modules/users/domain/scope.ts";
import {
    getUser,
    listUsers,
} from "@/modules/users/infrastructure/users.queries.ts";
import { orProblem } from "@/shared/errors.ts";
import { httpDesc, locationHeader, v1Path } from "@/shared/http.ts";
import { tags } from "@/shared/openapi.ts";
import { listUsersQuerySchema } from "@/shared/pagination.ts";
import { Problem, problem } from "@/shared/problem.ts";
import { actorOf } from "@/shared/session.ts";

export function mountUsers(app: OpenAPIHono<AppEnv>) {
    app.openapi(
        createRoute({
            method: "get",
            path: "/users",
            operationId: "listUsers",
            summary: "List users",
            tags: [tags.users],
            request: { query: listUsersQuerySchema },
            responses: {
                200: {
                    description: "Users you can see.",
                    content: {
                        "application/json": { schema: userListSchema },
                    },
                },
                401: problem(httpDesc.unauthorized),
                403: problem(httpDesc.forbidden),
                422: problem(httpDesc.invalid),
            },
        }),
        async (c) => {
            const { auth, db } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            const who = actorOf(session.user);
            if (!roleHasPermission(who.role, "user", "list")) {
                throw new Problem(403);
            }
            const query = c.req.valid("query");
            const listed = await listUsers(db, {
                who,
                page: query.page,
                pageSize: query.pageSize,
                q: query.q,
                sort: query.sort,
                role: query.role,
                banned:
                    query.banned === "true"
                        ? true
                        : query.banned === "false"
                          ? false
                          : undefined,
            });
            event.set({ "app.user.count": listed.data.length });
            return c.json(listed, 200);
        }
    );

    app.openapi(
        createRoute({
            method: "post",
            path: "/users",
            operationId: "createUser",
            summary: "Create a user",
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
                201: {
                    description: "The created User.",
                    headers: locationHeader,
                    content: {
                        "application/json": { schema: userOutSchema },
                    },
                },
                400: problem(httpDesc.badRequest),
                401: problem(httpDesc.unauthorized),
                403: problem(httpDesc.forbidden),
                409: problem(httpDesc.exists),
                422: problem(httpDesc.invalid),
            },
        }),
        async (c) => {
            const { auth, users } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            const body = c.req.valid("json");
            const user = orProblem(
                await users.create(actorOf(session.user), body)
            );
            c.header("Location", v1Path(`/users/${user.id}`));
            return c.json(user, 201);
        }
    );

    app.openapi(
        createRoute({
            method: "get",
            path: "/users/{id}",
            operationId: "getUser",
            summary: "Get a user",
            tags: [tags.users],
            request: { params: idParamSchema },
            responses: {
                200: {
                    description: "The User.",
                    content: {
                        "application/json": { schema: userOutSchema },
                    },
                },
                401: problem(httpDesc.unauthorized),
                403: problem(httpDesc.forbidden),
                404: problem(httpDesc.notFound),
            },
        }),
        async (c) => {
            const { auth, db } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            if (listScope(actorOf(session.user)) === "none") {
                throw new Problem(403);
            }
            event.set({ "app.target_user.id": c.req.valid("param").id });
            const found = await getUser(db, c.req.valid("param").id);
            if (!found) {
                throw new Problem(404);
            }
            return c.json(found, 200);
        }
    );

    for (const [action, banned] of [
        ["ban", true],
        ["unban", false],
    ] as const) {
        app.openapi(
            createRoute({
                method: "post",
                path: `/users/{id}/${action}`,
                operationId: `${action}User`,
                summary: banned ? "Ban a user" : "Unban a user",
                tags: [tags.users],
                request: { params: idParamSchema },
                responses: {
                    200: {
                        description: "The User.",
                        content: {
                            "application/json": { schema: userOutSchema },
                        },
                    },
                    401: problem(httpDesc.unauthorized),
                    403: problem(httpDesc.forbidden),
                    404: problem(httpDesc.notFound),
                    409: problem(httpDesc.lastAdmin),
                },
            }),
            async (c) => {
                const { auth, users } = c.var.scope.cradle;
                const session = await auth.api.getSession({
                    headers: c.req.raw.headers,
                });
                if (!session) {
                    throw new Problem(401);
                }
                const user = orProblem(
                    await users.setBanned(
                        actorOf(session.user),
                        c.req.valid("param").id,
                        banned
                    )
                );
                return c.json(user, 200);
            }
        );
    }

    app.openapi(
        createRoute({
            method: "put",
            path: "/users/{id}/role",
            operationId: "replaceUserRole",
            summary: "Set a user's Role",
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
                400: problem(httpDesc.badRequest),
                401: problem(httpDesc.unauthorized),
                403: problem(httpDesc.forbidden),
                404: problem(httpDesc.notFound),
                409: problem(httpDesc.lastAdmin),
                422: problem(httpDesc.invalid),
            },
        }),
        async (c) => {
            const { auth, users } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            const user = orProblem(
                await users.setRole(
                    actorOf(session.user),
                    c.req.valid("param").id,
                    c.req.valid("json").role
                )
            );
            return c.json(user, 200);
        }
    );
}
