import { describe, expect, it } from "vitest";
import {
    byUrl,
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
            }),
        ).toBe(true);
        expect(match({ queryKey: [{ url: "/trading-accounts-x" }] })).toBe(
            false,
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
        const rows = await fetchAll(async (cursor) => {
            seen.push(cursor);
            return pages[cursor ?? "start"];
        });
        expect(rows).toEqual([1, 2, 3]);
        expect(seen).toEqual([undefined, "b"]);
    });
});
