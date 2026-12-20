import type { OpenAPIHono, z } from "@hono/zod-openapi";
import { createRoute } from "@hono/zod-openapi";
import { permissionsFor } from "@propfirmcore/access/server";
import { meSchema } from "@propfirmcore/contracts/auth";
import type { Exec } from "@propfirmcore/db";
import { event } from "@propfirmcore/telemetry";
import type { Context } from "hono";
import type { AppEnv } from "@/container.ts";
import { kycForMe, kycOf } from "@/modules/kyc/index.ts";
import { httpDesc } from "@/shared/http.ts";
import { tags } from "@/shared/openapi.ts";
import { Problem, problem, problemBody } from "@/shared/problem.ts";
import { roleOf } from "@/shared/session.ts";

const validationPart = /^\[(?:body|query)\.?(?<path>[^\]]*)\] (?<msg>.*)$/su;

/** better-call's "[body.email] Invalid email; [body.x] …" as errors[]. */
export function validationErrors(message = "") {
    return message
        .split("; ")
        .map((part) => part.match(validationPart))
        .filter((m) => m !== null)
        .map(([, path, msg]) => ({ path: path ?? "", message: msg ?? "" }));
}

/** Better Auth errors (`{ code, message }`) reshaped as problem+json. */
export async function betterAuthProblem(c: Context, res: Response) {
    const body = (await res
        .clone()
        .json()
        .catch(() => null)) as { code?: string; message?: string } | null;
    const headers = new Headers(res.headers);
    headers.set("Content-Type", "application/problem+json");
    headers.delete("Content-Length");
    if (res.status === 429) {
        headers.set("Retry-After", res.headers.get("X-Retry-After") ?? "60");
    }
    // A body that fails Better Auth's schema is a 422, like every other route.
    if (body?.code === "VALIDATION_ERROR") {
        const p = problemBody(
            c,
            422,
            "validation_failed",
            "The request did not pass validation.",
            validationErrors(body.message)
        );
        event.set({ "app.error.code": p.code });
        return new Response(JSON.stringify(p), { status: 422, headers });
    }
    const code =
        body?.code?.toLowerCase() ??
        (res.status === 404 ? "not_found" : "auth_error");
    event.set({ "app.error.code": code });
    return new Response(
        JSON.stringify(problemBody(c, res.status, code, body?.message)),
        { status: res.status, headers }
    );
}

async function kycOfMe(db: Exec, userId: string) {
    const k = await kycOf(db, userId);
    return {
        kycVerified: k.status === "verified",
        kycStatus: k.status,
        kycLastError: k.lastError,
    };
}

export function mountAuth(app: OpenAPIHono<AppEnv>) {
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
            const { auth, db, firm } = c.var.scope.cradle;
            const session = await auth.api.getSession({
                headers: c.req.raw.headers,
            });
            if (!session) {
                throw new Problem(401);
            }
            return c.json(
                {
                    id: session.user.id,
                    email: session.user.email,
                    role: roleOf(session.user),
                    // Readonly in @propfirmcore/access; the wire shape is not.
                    permissions: permissionsFor(
                        roleOf(session.user)
                    ) as z.infer<typeof meSchema>["permissions"],
                    ...(await kycOfMe(db, session.user.id)),
                    kyc: kycForMe(firm),
                    affiliates: firm.modules.affiliates,
                },
                200
            );
        }
    );
    app.on(["POST", "GET"], "/auth/*", async (c) => {
        // Ingest keys are made by admins through /brokers, never by users.
        if (c.req.path.startsWith("/v1/auth/api-key/")) {
            throw new Problem(404);
        }
        const { auth } = c.var.scope.cradle;
        const res = await auth.handler(c.req.raw);
        if (res.status < 400) {
            return res;
        }
        return betterAuthProblem(c, res);
    });
}
