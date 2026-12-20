import type { IncomingMessage } from "node:http";
import { createServer } from "node:http";
import type { MockBook } from "@propfirmcore/mock-broker";
import {
    drift,
    handleBridge,
    makeIngestClient,
    makeTicker,
    postFill,
    postSnapshot,
    trySeedBook,
} from "@propfirmcore/mock-broker";
import { env } from "./env.ts";
import { log } from "./logger.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function isHealthy(url: string): Promise<boolean> {
    try {
        const res = await fetch(`${url}/health`);
        return res.ok;
    } catch {
        // mill not up
        return false;
    }
}

async function waitHealth(url: string) {
    // biome-ignore lint/performance/noAwaitInLoops: retry until the API answers
    while (!(await isHealthy(url))) {
        await sleep(500);
    }
}

async function readText(req: IncomingMessage): Promise<string> {
    const chunks: Buffer[] = [];
    for await (const c of req) {
        chunks.push(c as Buffer);
    }
    return Buffer.concat(chunks).toString();
}

/** `data.accountId` of a bridge payload, to seed its book first. */
function accountIdOf(raw: string): string | undefined {
    try {
        const id = (JSON.parse(raw) as { data?: { accountId?: unknown } }).data
            ?.accountId;
        return typeof id === "string" && id.length > 0 ? id : undefined;
    } catch {
        return undefined;
    }
}

const baseUrl = env.BASE_URL;
const apiKey = env.MOCK_INGEST_KEY;
const port = env.MOCK_BROKER_PORT;
const tickMs = env.TICK_MS;
const expectedKey = env.MOCK_BRIDGE_KEY;
const wantedIds = env.ACCOUNT_IDS;
const client = makeIngestClient(baseUrl, apiKey);
const books = new Map<string, MockBook>();

async function ensure(id: string) {
    if (books.has(id)) {
        return;
    }
    const book = await trySeedBook(client, id);
    if (!book) {
        return;
    }
    books.set(id, book);
    log.info({ id }, "seeded");
}

const server = createServer((req, res) => {
    if (req.method !== "POST") {
        res.writeHead(404).end();
        return;
    }
    const headers = Object.fromEntries(
        Object.entries(req.headers).map(([k, v]) => [k, String(v ?? "")])
    );
    void readText(req)
        .then(async (raw) => {
            const id = accountIdOf(raw);
            if (id) {
                await ensure(id);
            }
            const result = handleBridge(books, expectedKey, headers, raw);
            if (result.body) {
                res.writeHead(result.status, {
                    "content-type": "application/json",
                }).end(JSON.stringify(result.body));
                return;
            }
            res.writeHead(result.status).end();
        })
        .catch(() => {
            res.writeHead(400).end();
        });
});

server.listen(port, () => {
    log.info({ port, wantedIds }, "mock-broker");
});

async function tick() {
    for (const id of wantedIds) {
        // biome-ignore lint/performance/noAwaitInLoops: seed one account at a time, in configured order
        await ensure(id);
    }
    const ts = new Date().toISOString();
    for (const book of books.values()) {
        const { id } = book.account;
        if (!book.frozen) {
            drift(book);
            // biome-ignore lint/performance/noAwaitInLoops: a book's fill must land before its snapshot; books go in turn
            const fillStatus = await postFill(client, book, ts);
            if (fillStatus !== 202 && fillStatus !== 409) {
                log.warn({ id, status: fillStatus, kind: "fills" });
            }
        }
        const snapStatus = await postSnapshot(client, book, ts);
        if (snapStatus !== 202) {
            log.warn({ id, status: snapStatus, kind: "snapshot" });
        }
    }
}

await waitHealth(baseUrl);
log.info("mill up");

// The API restarts under tsx watch; a refused fetch must not kill the mill.
const runTick = makeTicker(tick, {
    onError: (err) => log.warn({ err, kind: "tick" }, "tick failing"),
    onRecover: () => log.info({ kind: "tick" }, "tick recovered"),
});
setInterval(() => void runTick(), tickMs);
void runTick();
