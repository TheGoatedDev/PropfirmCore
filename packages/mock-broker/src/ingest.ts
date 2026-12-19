import type { ClientInstance } from "@propfirmcore/api-client";
import {
    createClient,
    getIngestTradingAccount,
    submitFills,
    submitSnapshot,
} from "@propfirmcore/api-client";
import { snapshotToWire } from "@propfirmcore/contracts/ingest";
import {
    tradingAccountFromWire,
    tradingAccountWireSchema,
} from "@propfirmcore/contracts/trading-accounts";
import type { MockBook } from "./book.ts";
import { nextExternalId } from "./book.ts";

export function makeIngestClient(
    baseUrl: string,
    apiKey: string
): ClientInstance {
    return createClient({
        baseURL: `${baseUrl}/v1`,
        auth: apiKey,
        headers: { Origin: baseUrl },
    });
}

export async function trySeedBook(
    client: ClientInstance,
    id: string
): Promise<MockBook | null> {
    const { data, error } = await getIngestTradingAccount({
        client,
        path: { id },
        throwOnError: false,
    });
    if (error || !data) {
        return null;
    }
    const wire = tradingAccountWireSchema.parse(data);
    return {
        currency: wire.currency,
        // The book works in major units; the API sends minor units.
        account: tradingAccountFromWire(wire),
        frozen: false,
        seq: 0,
    };
}

export async function seedBooks(
    client: ClientInstance,
    ids: string[]
): Promise<Map<string, MockBook>> {
    const books = new Map<string, MockBook>();
    for (const id of ids) {
        // biome-ignore lint/performance/noAwaitInLoops: seed in order and stop at the first failure
        const book = await trySeedBook(client, id);
        if (!book) {
            throw new Error(`seed ${id}`);
        }
        books.set(id, book);
    }
    return books;
}

export async function postFill(
    client: ClientInstance,
    book: MockBook,
    ts: string
): Promise<number> {
    if (book.frozen) {
        return 409;
    }
    const { id } = book.account;
    const externalId = nextExternalId(book);
    const { status } = await submitFills({
        client,
        throwOnError: false,
        path: { id },
        // One fill per call, so its externalId keys the retry.
        headers: { "idempotency-key": externalId },
        body: {
            fills: [
                {
                    externalId,
                    positionId: `${id}-p`,
                    symbol: "EURUSD",
                    class: "fx",
                    qty: 1,
                    price: 1.1,
                    side: "buy",
                    ts,
                    multiplier: 100_000,
                    tickSize: 0.000_01,
                    currency: "USD",
                },
            ],
        },
    });
    if (status === 409) {
        book.frozen = true;
    }
    return status;
}

export async function postSnapshot(
    client: ClientInstance,
    book: MockBook,
    ts: string
): Promise<number> {
    const externalId = nextExternalId(book);
    const { status } = await submitSnapshot({
        client,
        throwOnError: false,
        path: { id: book.account.id },
        headers: { "idempotency-key": externalId },
        body: {
            ...snapshotToWire(
                {
                    externalId,
                    equity: book.account.equity,
                    balance: book.account.balance,
                    ts,
                    positions: [],
                },
                book.currency ?? "USD"
            ),
        },
    });
    return status;
}
