import { describe, expect, it, vi } from "vitest";
import { fetchServerSession } from "./session-server";

const me = { id: "u1", email: "a@b.c" };
const json = (body: unknown, status = 200) =>
    vi.fn(async () => new Response(JSON.stringify(body), { status }));

describe("fetchServerSession", () => {
    it("forwards only the cookie to /v1/auth/me", async () => {
        const fetch = json(me);
        const got = await fetchServerSession({
            url: "http://api:3000",
            cookie: "session=abc",
            fetch,
        });
        expect(got).toEqual(me);
        expect(fetch).toHaveBeenCalledWith(
            "http://api:3000/v1/auth/me",
            expect.objectContaining({ headers: { cookie: "session=abc" } }),
        );
    });

    it("skips the call without a cookie", async () => {
        const fetch = json(me);
        expect(
            await fetchServerSession({
                url: "http://api",
                cookie: undefined,
                fetch,
            }),
        ).toBeNull();
        expect(fetch).not.toHaveBeenCalled();
    });

    it("treats 401 and junk as signed out", async () => {
        const args = { url: "http://api", cookie: "s=1" };
        expect(
            await fetchServerSession({ ...args, fetch: json({}, 401) }),
        ).toBeNull();
        expect(
            await fetchServerSession({
                ...args,
                fetch: vi.fn(
                    async () => new Response("<html>", { status: 200 }),
                ),
            }),
        ).toBeNull();
    });

    it("gives up after 2s", async () => {
        vi.useFakeTimers();
        try {
            const fetch = vi.fn(
                (_: string, init?: RequestInit) =>
                    new Promise<Response>((_, reject) =>
                        init?.signal?.addEventListener("abort", () =>
                            reject(new Error("aborted")),
                        ),
                    ),
            );
            const pending = fetchServerSession({
                url: "http://api",
                cookie: "s=1",
                fetch,
            });
            await vi.advanceTimersByTimeAsync(2000);
            expect(await pending).toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });
});
