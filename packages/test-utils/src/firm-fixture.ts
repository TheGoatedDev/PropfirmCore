import { apiUrl } from "./ports.ts";

const base = `${apiUrl}/v1`;

function headers(cookie: string): Record<string, string> {
    return {
        origin: apiUrl,
        "idempotency-key": crypto.randomUUID(),
        "content-type": "application/json",
        cookie,
    };
}

/**
 * `fetch` for PUT /firm: reads the current ETag with the same headers first
 * and sends it as If-Match.
 */
export async function putFirm(
    url: string,
    init: RequestInit
): Promise<Response> {
    const sent = new Headers(init.headers);
    const got = await fetch(url, { headers: sent });
    sent.set("if-match", got.headers.get("etag") ?? '""');
    return fetch(url, { ...init, headers: sent });
}

/**
 * Int test files share one Firm config and run in any order. Other files add
 * products and buy them, so a PUT built from the seed file can drop a product
 * in use (409). This puts that state in place: an extra product with a paid
 * trading account on it. Returns the product id.
 */
export async function addProductInUse(
    admin: string,
    trader: string
): Promise<string> {
    const live = (await (
        await fetch(`${base}/firm`, { headers: headers(admin) })
    ).json()) as { products: { id?: string; name: string }[] };
    const name = `in-use-${crypto.randomUUID()}`;
    const put = await putFirm(`${base}/firm`, {
        method: "PUT",
        headers: headers(admin),
        body: JSON.stringify({
            ...live,
            products: [
                ...live.products,
                {
                    name,
                    brandId: "main",
                    brokers: ["loopback"],
                    phases: [
                        {
                            name: "eval",
                            kind: "eval",
                            balance: 1_000_000,
                            fee: 0,
                            ruleset: {
                                profitTarget: 0.1,
                                maxDrawdown: 0.1,
                                dailyDrawdown: 0.05,
                                minTradingDays: 0,
                            },
                        },
                    ],
                },
            ],
        }),
    });
    if (!put.ok) {
        throw new Error(`add product: ${put.status}`);
    }
    const after = (await put.json()) as typeof live;
    const id = after.products.find((p) => p.name === name)?.id;
    if (!id) {
        throw new Error("product not created");
    }
    const buy = await fetch(`${base}/products/${id}/buy`, {
        method: "POST",
        headers: headers(trader),
        body: JSON.stringify({ brokerId: "loopback" }),
    });
    if (!buy.ok) {
        throw new Error(`buy: ${buy.status}`);
    }
    return id;
}
