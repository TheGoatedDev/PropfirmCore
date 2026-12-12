import { describe, expect, it } from "vitest";
import { deriveOperationId, describeTags, withAuthOpenAPI } from "./openapi.ts";

describe("withAuthOpenAPI", () => {
    it("retags auth paths and describes groups", async () => {
        const spec = await withAuthOpenAPI(
            {
                paths: {},
            },
            {
                api: {
                    generateOpenAPISchema: async () => ({
                        paths: {
                            "/sign-in/email": { post: { tags: ["Default"] } },
                        },
                    }),
                },
            },
        );
        const signIn = spec.paths?.["/auth/sign-in/email"]?.post as
            | { tags: string[] }
            | undefined;
        expect(signIn?.tags).toEqual(["Authentication"]);
        const tags = spec.tags ?? [];
        expect(tags.every((t) => t.description)).toBe(true);
        expect(tags.map((t) => t.name)).toEqual(["Authentication"]);
    });
});

describe("describeTags", () => {
    it("fills unknown groups", () => {
        expect(describeTags({ "/x": { get: { tags: ["mystery"] } } })).toEqual([
            { name: "mystery", description: "mystery endpoints." },
        ]);
    });
});

describe("auth operations", () => {
    it("derive a camelCase verbNoun operationId", () => {
        expect(deriveOperationId("post", "/auth/revoke-session")).toBe(
            "revokeSession",
        );
        expect(deriveOperationId("get", "/auth/callback/{id}")).toBe(
            "getCallback",
        );
        expect(deriveOperationId("post", "/auth/callback/{id}")).toBe(
            "submitCallback",
        );
        expect(deriveOperationId("get", "/auth/account-info")).toBe(
            "getAccountInfo",
        );
    });

    it("fill ids and summaries, answer errors as problem+json, hide ok/error", async () => {
        const spec = await withAuthOpenAPI(
            { paths: {} },
            {
                api: {
                    generateOpenAPISchema: async () => ({
                        paths: {
                            "/revoke-session": {
                                post: {
                                    description: "Revoke a session",
                                    requestBody: {},
                                    responses: {
                                        200: { description: "ok" },
                                        400: {
                                            description: "bad",
                                            content: { "application/json": {} },
                                        },
                                    },
                                },
                            },
                            "/ok": { get: {} },
                            "/error": { get: {} },
                        },
                    }),
                },
            },
        );
        expect(Object.keys(spec.paths ?? {})).toEqual(["/auth/revoke-session"]);
        const op = spec.paths?.["/auth/revoke-session"]?.post as {
            operationId: string;
            summary: string;
            responses: Record<string, { content?: Record<string, unknown> }>;
        };
        expect(op.operationId).toBe("revokeSession");
        expect(op.summary).toBe("Revoke a session");
        expect(Object.keys(op.responses[400]?.content ?? {})).toEqual([
            "application/problem+json",
        ]);
        expect(op.responses[415]).toBeTruthy();
        expect(op.responses[406]).toBeTruthy();
    });
});

describe("cross-cutting errors", () => {
    it("document 415 on bodies and 409 on POSTs", async () => {
        const spec = await withAuthOpenAPI(
            {
                paths: {
                    "/x": {
                        post: { requestBody: {}, responses: { 201: {} } },
                        get: { responses: { 200: {} } },
                    },
                },
            },
            { api: {} },
        );
        const post = spec.paths?.["/x"]?.post as {
            responses: Record<string, unknown>;
        };
        const get = spec.paths?.["/x"]?.get as {
            responses: Record<string, unknown>;
        };
        expect(Object.keys(post.responses).sort()).toEqual(
            ["201", "406", "409", "415", "422", "504"].sort(),
        );
        expect(Object.keys(get.responses).sort()).toEqual([
            "200",
            "406",
            "504",
        ]);
    });
});
