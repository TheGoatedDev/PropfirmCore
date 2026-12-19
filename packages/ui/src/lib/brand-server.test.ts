import type { BrandView } from "@propfirmcore/contracts/brand";
import { describe, expect, it, vi } from "vitest";
import { createBrandSource } from "./brand-server";

const set = vi.hoisted(() => vi.fn());
vi.mock("@propfirmcore/telemetry", () => ({ event: { set } }));

const acme: BrandView = {
    name: "Acme",
    firmName: null,
    siblings: [],
    logoUrl: null,
    logoDarkUrl: null,
    faviconUrl: null,
    supportEmail: null,
    defaultMode: "dark",
    theme: { light: { brand: "#e11d48" }, dark: {}, radius: null },
};

const ok = (body: unknown) =>
    vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }));

describe("createBrandSource", () => {
    it("records cache hit, miss and error on the wide event", async () => {
        const brand = createBrandSource({ url: "http://api", fetch: ok(acme) });
        await brand();
        await brand();
        await createBrandSource({
            url: "http://api",
            fetch: vi.fn(() => Promise.reject(new Error("down"))),
        })();
        expect(set.mock.calls.map(([f]) => f["app.brand.cache"])).toEqual([
            "miss",
            "hit",
            "error",
        ]);
    });

    it("fetches the public brand from the API", async () => {
        const fetch = ok(acme);
        const brand = createBrandSource({ url: "http://api:3000", fetch });
        expect(await brand()).toEqual(acme);
        expect(fetch).toHaveBeenCalledWith(
            "http://api:3000/v1/firm/brand",
            expect.objectContaining({ signal: expect.any(AbortSignal) })
        );
    });

    it("serves from memory for 10s, then fetches again", async () => {
        let now = 0;
        const fetch = ok(acme);
        const brand = createBrandSource({
            url: "http://api",
            fetch,
            now: () => now,
        });
        await brand();
        now = 9999;
        await brand();
        expect(fetch).toHaveBeenCalledTimes(1);
        now = 10_000;
        await brand();
        expect(fetch).toHaveBeenCalledTimes(2);
    });

    it("gives up after 500ms and does not cache the miss", async () => {
        vi.useFakeTimers();
        try {
            const fetch = vi.fn(
                (_: string, init?: RequestInit) =>
                    new Promise<Response>((_resolve, reject) =>
                        init?.signal?.addEventListener("abort", () =>
                            reject(new Error("aborted"))
                        )
                    )
            );
            const brand = createBrandSource({ url: "http://api", fetch });
            const pending = brand();
            await vi.advanceTimersByTimeAsync(500);
            expect(await pending).toBeNull();
            void brand();
            expect(fetch).toHaveBeenCalledTimes(2);
        } finally {
            vi.useRealTimers();
        }
    });

    it("returns null on an error status or a malformed body", async () => {
        const down = createBrandSource({
            url: "http://api",
            fetch: vi.fn(async () => new Response("", { status: 503 })),
        });
        expect(await down()).toBeNull();
        const junk = createBrandSource({
            url: "http://api",
            fetch: ok({ name: 1 }),
        });
        expect(await junk()).toBeNull();
    });

    it("forwards the host and caches each host on its own", async () => {
        const fetch = ok(acme);
        const brand = createBrandSource({ url: "http://api", fetch });
        await brand("beta.test");
        await brand("BETA.test");
        await brand("acme.test");
        expect(fetch).toHaveBeenCalledTimes(2);
        expect(fetch).toHaveBeenNthCalledWith(
            1,
            "http://api/v1/firm/brand",
            expect.objectContaining({
                headers: { "x-forwarded-host": "beta.test" },
            })
        );
    });

    it("keeps at most 64 hosts, dropping the oldest", async () => {
        const fetch = ok(acme);
        const brand = createBrandSource({ url: "http://api", fetch });
        for (let i = 0; i <= 64; i += 1) {
            // biome-ignore lint/performance/noAwaitInLoops: cache order is the point
            await brand(`h${i}.test`);
        }
        await brand("h64.test");
        expect(fetch).toHaveBeenCalledTimes(65);
        await brand("h0.test");
        expect(fetch).toHaveBeenCalledTimes(66);
    });
});
