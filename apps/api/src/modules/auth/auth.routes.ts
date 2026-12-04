import { createRoute, type OpenAPIHono, type z } from "@hono/zod-openapi";
import { permissionsFor } from "@propfirmcore/access/server";
import { meSchema } from "@propfirmcore/contracts/auth";
import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type { Db } from "@propfirmcore/db";
import type { Context } from "hono";
import { kycForMe, kycVerifiedOf } from "@/modules/kyc/index.ts";
import type { Auth } from "@/shared/auth.ts";
import { httpDesc } from "@/shared/http.ts";
import { tags } from "@/shared/openapi.ts";
import { Problem, problem, problemBody } from "@/shared/problem.ts";
import { roleOf } from "@/shared/session.ts";

/** Better Auth errors (`{ code, message }`) reshaped as problem+json. */
async function betterAuthProblem(c: Context, res: Response) {
    const body = (await res
        .clone()
        .json()
        .catch(() => null)) as { code?: string; message?: string } | null;
    const headers = new Headers(res.headers);
    headers.set("Content-Type", "application/problem+json");
    headers.delete("Content-Length");
    const code = body?.code?.toLowerCase() ?? undefined;
    return new Response(
        JSON.stringify(
            problemBody(
                c,
                res.status,
                code ?? (res.status === 404 ? "not_found" : "auth_error"),
                body?.message,
            ),
        ),
        { status: res.status, headers },
    );
}

type Deps = { auth: Auth; db: Db; firm: FirmConfig };

export function mountAuth(app: OpenAPIHono, deps: Deps) {
    app.openapi(
        createRoute({
            method: "get",
            path: "/auth/me",
            operationId: "getMe",
            summary: "Get the signed-in user",
            tags: [tags.authentication],
            responses: {
                200: {
                    description: "The signed-in user.",
                    content: { "application/json": { schema: meSchema } },
                },
                401: problem(httpDesc.unauthorized),
            },
        }),
        async (c) => {
            const session = await deps.auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) throw new Problem(401);
            return c.json(
                {
                    id: session.user.id,
                    email: session.user.email,
                    role: roleOf(session.user),
                    // Readonly in @propfirmcore/access; the wire shape is not.
                    permissions: permissionsFor(
                        roleOf(session.user),
                    ) as z.infer<typeof meSchema>["permissions"],
                    kycVerified: await kycVerifiedOf(deps.db, session.user.id),
                    kyc: kycForMe(deps.firm),
                },
                200,
            );
        },
    );
    app.on(["POST", "GET"], "/auth/*", async (c) => {
        const res = await deps.auth.handler(c.req.raw);
        if (res.status < 400) return res;
        return betterAuthProblem(c, res);
    });
}
