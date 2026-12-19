import { expect, it as test } from "vitest";
import { edgeRoute } from "./edge.ts";

test("sends /api to the API without the prefix, like infra/Caddyfile", () => {
    expect(edgeRoute("/api/v1/firm/brand?x=1", { api: 1, web: 2 })).toEqual({
        port: 1,
        path: "/v1/firm/brand?x=1",
    });
    expect(edgeRoute("/api", { api: 1, web: 2 })).toEqual({
        port: 1,
        path: "/",
    });
});

test("sends everything else to the web server unchanged", () => {
    expect(edgeRoute("/signin", { api: 1, web: 2 })).toEqual({
        port: 2,
        path: "/signin",
    });
    expect(edgeRoute("/apis", { api: 1, web: 2 })).toEqual({
        port: 2,
        path: "/apis",
    });
});
