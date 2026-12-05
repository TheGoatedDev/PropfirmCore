import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { describe, expect, it } from "vitest";
import { validateResponses } from "./route-guards.ts";

function api(body: unknown, strict = true) {
    const app = new OpenAPIHono();
    app.use("*", validateResponses(app as never, "", strict));
    app.openapi(
        createRoute({
            method: "get",
            path: "/things/{id}",
            request: { params: z.object({ id: z.string() }) },
            responses: {
                200: {
                    description: "A thing.",
                    content: {
                        "application/json": {
                            schema: z.object({ id: z.string() }),
                        },
                    },
                },
            },
        }),
        (c) => c.json(body as { id: string }, 200),
    );
    return app;
}

describe("validateResponses", () => {
    it("strips keys the spec does not declare", async () => {
        const res = await api({ id: "a", secret: "x" }).request("/things/a");
        expect(await res.json()).toEqual({ id: "a" });
    });

    it("a response off the spec is a 500 outside production", async () => {
        const res = await api({ id: 1 }).request("/things/a");
        expect(res.status).toBe(500);
        expect((await res.json()).code).toBe("response_invalid");
    });

    it("in production it is sent as is", async () => {
        const res = await api({ id: 1 }, false).request("/things/a");
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ id: 1 });
    });
});
