import { isCuid } from "@paralleldrive/cuid2";
import {
    addProductInUse,
    putFirm,
} from "@propfirmcore/test-utils/firm-fixture";
import { expect, it as test } from "vitest";
import { defaultFirmPath, loadFirmFromPath } from "./firm.repo.ts";

const etagPattern = /^"[0-9a-f]+"$/u;
const contrastMessage = /needs 3:1/u;

const base = `http://localhost:${process.env.TEST_API_PORT ?? 3000}/v1`;

function cookie(res: Response): string {
    return res.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; ");
}

function post(
    path: string,
    body?: unknown,
    headers: Record<string, string> = {}
): Promise<Response> {
    return fetch(`${base}${path}`, {
        method: "POST",
        headers: {
            origin: new URL(base).origin,
            "idempotency-key": crypto.randomUUID(),
            ...(body === undefined
                ? {}
                : { "content-type": "application/json" }),
            ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
}

test("seed GET /firm; admin PUT; trader 403; in-use product blocked", async () => {
    const seed = loadFirmFromPath(defaultFirmPath());
    const signin = await post("/auth/sign-in/email", {
        email: "admin@example.com",
        password: "changeme",
    });
    expect(signin.ok).toBe(true);
    const op = { cookie: cookie(signin) };

    const me = await fetch(`${base}/auth/me`, {
        headers: {
            origin: new URL(base).origin,
            "idempotency-key": crypto.randomUUID(),
            cookie: op.cookie,
        },
    });
    expect(me.ok).toBe(true);
    const who = (await me.json()) as { role: string };
    expect(who.role).toBe("admin");

    const got = await fetch(`${base}/firm`, {
        headers: {
            origin: new URL(base).origin,
            "idempotency-key": crypto.randomUUID(),
            cookie: op.cookie,
        },
    });
    expect(got.status).toBe(200);
    const live = (await got.json()) as { id: string; name: string };
    expect(live.id).toBe(seed.id);
    expect(live.name).toBe(seed.name);

    const email = `f${Date.now()}@example.com`;
    const signup = await post("/auth/sign-up/email", {
        name: "Trader",
        email,
        password: "password12",
    });
    expect(signup.ok).toBe(true);
    const trader = { cookie: cookie(signup) };
    const traderMe = await fetch(`${base}/auth/me`, {
        headers: {
            origin: new URL(base).origin,
            "idempotency-key": crypto.randomUUID(),
            cookie: trader.cookie,
        },
    });
    const traderWho = (await traderMe.json()) as { role: string };
    expect(traderWho.role).toBe("trader");
    // Other files leave products in use; this test must not drop them.
    await addProductInUse(op.cookie, trader.cookie);

    const forbidden = await putFirm(`${base}/firm`, {
        method: "PUT",
        headers: {
            origin: new URL(base).origin,
            "idempotency-key": crypto.randomUUID(),
            "content-type": "application/json",
            cookie: trader.cookie,
        },
        body: JSON.stringify(seed),
    });
    expect(forbidden.status).toBe(403);

    // Build on the live config: other files add products this must keep.
    const current = (await (
        await fetch(`${base}/firm`, { headers: op })
    ).json()) as typeof seed;
    const renamed = { ...current, name: "Renamed" };
    const put = await putFirm(`${base}/firm`, {
        method: "PUT",
        headers: {
            origin: new URL(base).origin,
            "idempotency-key": crypto.randomUUID(),
            "content-type": "application/json",
            cookie: op.cookie,
        },
        body: JSON.stringify(renamed),
    });
    expect(put.status).toBe(200);
    expect(((await put.json()) as { name: string }).name).toBe("Renamed");

    const buy = await post(
        "/products/load/buy",
        { brokerId: "loopback" },
        { cookie: trader.cookie }
    );
    expect(buy.ok).toBe(true);

    const dropped = {
        ...renamed,
        products: renamed.products.filter((p) => p.id !== "load"),
    };
    const blocked = await putFirm(`${base}/firm`, {
        method: "PUT",
        headers: {
            origin: new URL(base).origin,
            "idempotency-key": crypto.randomUUID(),
            "content-type": "application/json",
            cookie: op.cookie,
        },
        body: JSON.stringify(dropped),
    });
    expect(blocked.status).toBe(409);

    // Leave the shared config as other files expect it.
    const restored = await putFirm(`${base}/firm`, {
        method: "PUT",
        headers: {
            origin: new URL(base).origin,
            "idempotency-key": crypto.randomUUID(),
            "content-type": "application/json",
            cookie: op.cookie,
        },
        body: JSON.stringify({ ...renamed, name: seed.name }),
    });
    expect(restored.status).toBe(200);
});

test("PUT /firm mints ids; rejects unknown ids", async () => {
    const seed = loadFirmFromPath(defaultFirmPath());
    const signin = await post("/auth/sign-in/email", {
        email: "admin@example.com",
        password: "changeme",
    });
    expect(signin.ok).toBe(true);
    const cookieHeader = cookie(signin);

    const got = await fetch(`${base}/firm`, {
        headers: {
            origin: new URL(base).origin,
            "idempotency-key": crypto.randomUUID(),
            cookie: cookieHeader,
        },
    });
    expect(got.status).toBe(200);
    const live = (await got.json()) as typeof seed;

    const evalOnly = {
        name: "minted",
        brandId: "main",
        brokers: [live.brokers[0]?.id ?? "loopback"],
        phases: [
            {
                name: "eval",
                kind: "eval" as const,
                balance: 5_000_000,
                fee: 0,
                ruleset: {
                    profitTarget: 0.06,
                    maxDrawdown: 0.05,
                    dailyDrawdown: 0.02,
                    minTradingDays: 0,
                },
            },
        ],
    };

    const created = await putFirm(`${base}/firm`, {
        method: "PUT",
        headers: {
            origin: new URL(base).origin,
            "idempotency-key": crypto.randomUUID(),
            "content-type": "application/json",
            cookie: cookieHeader,
        },
        body: JSON.stringify({
            ...live,
            products: [...live.products, evalOnly],
        }),
    });
    expect(created.status).toBe(200);
    const after = (await created.json()) as typeof seed;
    const minted = after.products.find((p) => p.name === "minted");
    expect(isCuid(minted?.id ?? "")).toBe(true);

    const unknown = await putFirm(`${base}/firm`, {
        method: "PUT",
        headers: {
            origin: new URL(base).origin,
            "idempotency-key": crypto.randomUUID(),
            "content-type": "application/json",
            cookie: cookieHeader,
        },
        body: JSON.stringify({
            ...after,
            products: [
                ...after.products,
                { ...evalOnly, id: "nope", name: "ghost" },
            ],
        }),
    });
    expect(unknown.status).toBe(422);
});

test("PUT /firm needs the current ETag as If-Match", async () => {
    const signin = await post("/auth/sign-in/email", {
        email: "admin@example.com",
        password: "changeme",
    });
    const headers = {
        origin: new URL(base).origin,
        "content-type": "application/json",
        cookie: cookie(signin),
    };
    const got = await fetch(`${base}/firm`, { headers });
    const etag = got.headers.get("etag");
    expect(etag).toMatch(etagPattern);
    const live = await got.json();

    const missing = await fetch(`${base}/firm`, {
        method: "PUT",
        headers,
        body: JSON.stringify(live),
    });
    expect(missing.status).toBe(428);
    expect((await missing.json()).code).toBe("precondition_required");

    const stale = await fetch(`${base}/firm`, {
        method: "PUT",
        headers: { ...headers, "if-match": '"stale"' },
        body: JSON.stringify(live),
    });
    expect(stale.status).toBe(412);
    expect((await stale.json()).code).toBe("precondition_failed");

    const ok = await fetch(`${base}/firm`, {
        method: "PUT",
        headers: { ...headers, "if-match": etag ?? "" },
        body: JSON.stringify(live),
    });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("etag")).toBe(etag);
});

test("PUT /firm keeps the order products and brokers were sent in", async () => {
    const signin = await post("/auth/sign-in/email", {
        email: "admin@example.com",
        password: "changeme",
    });
    const headers = {
        origin: new URL(base).origin,
        "content-type": "application/json",
        cookie: cookie(signin),
    };
    const got = await fetch(`${base}/firm`, { headers });
    const live = await got.json();
    // Editing the first product rewrites its row, which moves it in the heap.
    const [first, ...rest] = live.products;
    const sent = {
        ...live,
        products: [{ ...first, name: `${first.name} edited` }, ...rest],
    };
    const put = await fetch(`${base}/firm`, {
        method: "PUT",
        headers: { ...headers, "if-match": got.headers.get("etag") ?? "" },
        body: JSON.stringify(sent),
    });
    expect(put.status).toBe(200);
    const after = await (await fetch(`${base}/firm`, { headers })).json();
    const ids = (xs: { id: string }[]) => xs.map((x) => x.id);
    expect(ids(after.products)).toEqual(ids(sent.products));
    expect(ids(after.brokers)).toEqual(ids(sent.brokers));
    // Put the name back for later tests.
    const restore = await fetch(`${base}/firm`, {
        method: "PUT",
        headers: { ...headers, "if-match": put.headers.get("etag") ?? "" },
        body: JSON.stringify(live),
    });
    expect(restore.status).toBe(200);
});

test("GET /firm/brand is public and sends only brand fields", async () => {
    const signin = await post("/auth/sign-in/email", {
        email: "admin@example.com",
        password: "changeme",
    });
    const headers = {
        origin: new URL(base).origin,
        "content-type": "application/json",
        cookie: cookie(signin),
    };
    const got = await fetch(`${base}/firm`, { headers });
    const etag = got.headers.get("etag") ?? "";
    const live = (await got.json()) as {
        name: string;
        brands: [Record<string, unknown>, ...Record<string, unknown>[]];
    };
    const withLook = (look: object) => ({
        ...live,
        brands: [{ ...live.brands[0], ...look }, ...live.brands.slice(1)],
    });

    const brand = {
        logoUrl: "https://cdn.example.com/logo.svg",
        logoDarkUrl: "/brand/logo-dark.svg",
        faviconUrl: "/brand/favicon.ico",
        supportEmail: "help@example.com",
    };
    const put = await fetch(`${base}/firm`, {
        method: "PUT",
        headers: { ...headers, "if-match": etag },
        body: JSON.stringify(withLook(brand)),
    });
    expect(put.status).toBe(200);

    const pub = await fetch(`${base}/firm/brand`);
    expect(pub.status).toBe(200);
    expect(pub.headers.get("etag")).toMatch(etagPattern);
    expect(pub.headers.get("cache-control")).toBe("no-cache");
    const body = (await pub.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ name: live.name, ...brand });
    for (const key of ["brokers", "products", "checkout", "modules", "id"]) {
        expect(body).not.toHaveProperty(key);
    }

    const unsafe = await fetch(`${base}/firm`, {
        method: "PUT",
        headers: { ...headers, "if-match": put.headers.get("etag") ?? "" },
        body: JSON.stringify(withLook({ logoUrl: "javascript:alert(1)" })),
    });
    expect(unsafe.status).toBe(422);

    const unreadable = await fetch(`${base}/firm`, {
        method: "PUT",
        headers: { ...headers, "if-match": put.headers.get("etag") ?? "" },
        body: JSON.stringify(withLook({ color: "#fff59d" })),
    });
    expect(unreadable.status).toBe(422);
    const problem = (await unreadable.json()) as {
        errors: { path: string; message: string }[];
    };
    expect(problem.errors[0]?.path).toBe("brands.0.color");
    expect(problem.errors[0]?.message).toMatch(contrastMessage);

    const colored = await fetch(`${base}/firm`, {
        method: "PUT",
        headers: { ...headers, "if-match": put.headers.get("etag") ?? "" },
        body: JSON.stringify(
            withLook({ ...brand, color: "#e11d48", defaultMode: "dark" })
        ),
    });
    expect(colored.status).toBe(200);
    const themed = (await (await fetch(`${base}/firm/brand`)).json()) as {
        defaultMode: string;
        theme: { light: Record<string, string> };
    };
    expect(themed.defaultMode).toBe("dark");
    expect(themed.theme.light.brand).toBe("#e11d48");

    const restored = await fetch(`${base}/firm`, {
        method: "PUT",
        headers: { ...headers, "if-match": colored.headers.get("etag") ?? "" },
        body: JSON.stringify(live),
    });
    expect(restored.status).toBe(200);
});

test("PUT /firm keeps Brands in order; a Brand with products or a shared host is refused", async () => {
    const signin = await post("/auth/sign-in/email", {
        email: "admin@example.com",
        password: "changeme",
    });
    const headers = {
        origin: new URL(base).origin,
        "content-type": "application/json",
        cookie: cookie(signin),
    };
    const put = (body: unknown) =>
        putFirm(`${base}/firm`, {
            method: "PUT",
            headers,
            body: JSON.stringify(body),
        });
    interface Live {
        brands: { id: string; name: string; hosts: string[] }[];
        products: { id?: string; name: string; brandId: string }[];
    }
    const live = (await (
        await fetch(`${base}/firm`, { headers })
    ).json()) as Live;
    const id = `beta${crypto.randomUUID().slice(0, 8)}`;
    const beta = { id, name: "Beta", hosts: [`${id}.localhost`], listed: true };
    const { id: _, ...first } = live.products[0];
    const product = { ...first, name: `on ${id}`, brandId: id };

    const added = await put({
        ...live,
        brands: [...live.brands, beta],
        products: [...live.products, product],
    });
    expect(added.status).toBe(200);
    const after = (await added.json()) as Live;
    expect(after.brands.map((b) => b.id)).toEqual([
        ...live.brands.map((b) => b.id),
        id,
    ]);
    expect(after.products.find((p) => p.name === product.name)?.brandId).toBe(
        id
    );

    // The default Brand takes Beta's host too: refused at the second holder.
    const shared = await put({
        ...after,
        brands: after.brands.map((b) =>
            b.id === id ? b : { ...b, hosts: [...b.hosts, ...beta.hosts] }
        ),
    });
    expect(shared.status).toBe(422);

    const orphan = await put({
        ...after,
        brands: after.brands.filter((b) => b.id !== id),
    });
    expect(orphan.status).toBe(422);
    const problem = (await orphan.json()) as { errors: { path: string }[] };
    expect(problem.errors.map((e) => e.path)).toContain(
        `products.${after.products.length - 1}.brandId`
    );

    const restored = await put({
        ...after,
        brands: after.brands.filter((b) => b.id !== id),
        products: after.products.filter((p) => p.brandId !== id),
    });
    expect(restored.status).toBe(200);
});
