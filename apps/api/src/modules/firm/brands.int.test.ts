import { putFirm } from "@propfirmcore/test-utils/firm-fixture";
import { expect, it as test } from "vitest";

const base = `http://localhost:${process.env.TEST_API_PORT ?? 3000}/v1`;

function cookie(res: Response): string {
    return res.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; ");
}

function call(
    method: string,
    path: string,
    headers: Record<string, string>,
    body?: unknown
): Promise<Response> {
    return fetch(`${base}${path}`, {
        method,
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

interface Live {
    brands: { id: string; name: string; hosts: string[] }[];
    products: {
        id?: string;
        name: string;
        brandId: string;
        phases: { fee?: number }[];
    }[];
}

test("a trader on a Brand host sees and buys only that Brand's Products", async () => {
    const admin = {
        cookie: cookie(
            await call(
                "POST",
                "/auth/sign-in/email",
                {},
                {
                    email: "admin@example.com",
                    password: "changeme",
                }
            )
        ),
    };
    const live = (await (await call("GET", "/firm", admin)).json()) as Live;
    const id = `b${crypto.randomUUID().slice(0, 8)}`;
    const host = `${id}.localhost`;
    const { id: _, ...first } = live.products[0];
    // Free, so a buy opens a trading account at once.
    const free = {
        ...first,
        phases: first.phases.map((ph) => ({ ...ph, fee: 0 })),
    };
    const name = `on ${id}`;
    const mainName = `main for ${id}`;
    const put = await putFirm(`${base}/firm`, {
        method: "PUT",
        headers: {
            ...admin,
            origin: new URL(base).origin,
            "content-type": "application/json",
        },
        body: JSON.stringify({
            ...live,
            brands: [...live.brands, { id, name: "Beta", hosts: [host] }],
            products: [
                ...live.products,
                { ...free, name, brandId: id },
                { ...free, name: mainName, brandId: live.brands[0].id },
            ],
        }),
    });
    expect(put.status).toBe(200);
    const after = (await put.json()) as Live;
    const betaProduct = after.products.find((p) => p.name === name)?.id;
    const mainProduct = after.products.find((p) => p.name === mainName)?.id;

    const signup = await call(
        "POST",
        "/auth/sign-up/email",
        {},
        {
            name: "Trader",
            email: `${id}@example.com`,
            password: "password12",
        }
    );
    const { user } = (await signup.clone().json()) as { user: { id: string } };
    const onBeta = { cookie: cookie(signup), "x-forwarded-host": host };
    const onMain = { cookie: cookie(signup) };

    const catalog = (await (await call("GET", "/products", onBeta)).json()) as {
        data: { id: string }[];
    };
    expect(catalog.data.map((p) => p.id)).toEqual([betaProduct]);
    const mainCatalog = (await (
        await call("GET", "/products", onMain)
    ).json()) as { data: { id: string }[] };
    expect(mainCatalog.data.map((p) => p.id)).not.toContain(betaProduct);

    const crossBuy = await call(
        "POST",
        `/products/${mainProduct}/buy`,
        onBeta,
        {
            brokerId: "loopback",
        }
    );
    expect(crossBuy.status).toBe(422);
    const crossBuyBack = await call(
        "POST",
        `/products/${betaProduct}/buy`,
        onMain,
        { brokerId: "loopback" }
    );
    expect(crossBuyBack.status).toBe(422);

    for (const [who, product] of [
        [onBeta, betaProduct],
        [onMain, mainProduct],
    ] as const) {
        // biome-ignore lint/performance/noAwaitInLoops: two buys, in order
        const buy = await call("POST", `/products/${product}/buy`, who, {
            brokerId: "loopback",
        });
        expect(buy.ok).toBe(true);
    }

    // trader-web lists through /users/{id}/trading-accounts; both lists scope.
    for (const path of [
        "/trading-accounts",
        `/users/${user.id}/trading-accounts`,
    ]) {
        const productsOf = async (who: Record<string, string>) =>
            (
                (await (await call("GET", path, who)).json()) as {
                    data: { productId: string }[];
                }
            ).data.map((a) => a.productId);
        // biome-ignore lint/performance/noAwaitInLoops: two lists, in order
        expect(await productsOf(onBeta), path).toEqual([betaProduct]);
        expect(await productsOf(onMain), path).toEqual([mainProduct]);
    }

    // An account opens only on its own Brand's host, with what hangs off it.
    const { data: betaAccounts } = (await (
        await call("GET", "/trading-accounts", onBeta)
    ).json()) as { data: { id: string }[] };
    const betaAccount = betaAccounts[0].id;
    for (const sub of ["", "/fills", "/snapshots", "/breaches"]) {
        const path = `/trading-accounts/${betaAccount}${sub}`;
        // biome-ignore lint/performance/noAwaitInLoops: a few reads, in order
        expect((await call("GET", path, onBeta)).status, path).toBe(200);
        expect((await call("GET", path, onMain)).status, path).toBe(404);
    }
});
