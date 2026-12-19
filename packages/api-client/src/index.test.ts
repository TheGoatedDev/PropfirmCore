import { describe, expect, it } from "vitest";
import { client } from "./gen/.kubb/client.ts";
import {
    byUrl,
    configureApiClient,
    createClient,
    errorMessage,
    fetchAll,
    getFirm,
    getTradingAccountQueryKey,
    listTradingAccountsQueryKey,
    problemOf,
} from "./index.ts";

const problem = {
    type: "https://api.example.com/problems/not-found",
    title: "Not Found",
    status: 404,
    detail: "No such firm.",
    instance: "req-1",
    code: "not_found",
};

function failing() {
    return createClient({
        baseURL: "http://api.test/v1",
        transport: async () =>
            Response.json(problem, {
                status: 404,
                headers: { "content-type": "application/problem+json" },
            }),
    });
}

describe("problemOf", () => {
    it("reads the problem+json body a failed call throws", async () => {
        const err = await getFirm({ client: failing() }).catch((e) => e);
        expect(problemOf(err)?.code).toBe("not_found");
        expect(errorMessage(err, "Load failed")).toBe("No such firm.");
    });

    it("is undefined for other errors", () => {
        expect(problemOf(new Error("boom"))).toBeUndefined();
        expect(errorMessage(new Error("boom"), "Load failed")).toBe("boom");
        expect(errorMessage(null, "Load failed")).toBe("Load failed");
    });
});

describe("byUrl", () => {
    it("matches list and nested keys under a url", () => {
        const match = byUrl("/trading-accounts");
        expect(match({ queryKey: listTradingAccountsQueryKey() })).toBe(true);
        expect(
            match({
                queryKey: getTradingAccountQueryKey({ path: { id: "a" } }),
            })
        ).toBe(true);
        expect(match({ queryKey: [{ url: "/trading-accounts-x" }] })).toBe(
            false
        );
        expect(match({ queryKey: ["trading-accounts"] })).toBe(false);
    });
});

describe("fetchAll", () => {
    it("follows nextCursor to the last page", async () => {
        const pages: Record<
            string,
            { data: number[]; nextCursor: string | null }
        > = {
            start: { data: [1, 2], nextCursor: "b" },
            b: { data: [3], nextCursor: null },
        };
        const seen: (string | undefined)[] = [];
        const rows = await fetchAll((cursor) => {
            seen.push(cursor);
            return Promise.resolve(pages[cursor ?? "start"]);
        });
        expect(rows).toEqual([1, 2, 3]);
        expect(seen).toEqual([undefined, "b"]);
    });
});

describe("configureApiClient link", () => {
    it("sends the PostHog ids and reports a failed call with its request id", async () => {
        const seen: Record<string, string>[] = [];
        const captured: (string | undefined)[] = [];
        configureApiClient({
            baseURL: "http://api.test/v1",
            platform: "test",
            version: "abc123",
            link: {
                sessionId: () => "s-1",
                distinctId: () => "d-1",
                captureError: (_err, requestId) => captured.push(requestId),
            },
        });
        client.setConfig({
            transport: (request) => {
                seen.push(request.headers);
                return Promise.resolve(
                    Response.json(problem, {
                        status: 404,
                        headers: {
                            "content-type": "application/problem+json",
                            "x-request-id": "req-1",
                        },
                    })
                );
            },
        });
        await getFirm().catch(() => undefined);
        expect(seen[0]).toMatchObject({
            "X-PostHog-Session-ID": "s-1",
            "X-PostHog-Distinct-ID": "d-1",
            "X-Client-Version": "abc123",
            "X-Client-Platform": "test",
        });
        expect(captured).toEqual(["req-1"]);
    });
});
