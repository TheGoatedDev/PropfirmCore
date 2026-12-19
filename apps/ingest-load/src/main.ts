import { fork } from "node:child_process";
import { readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ClientInstance } from "@propfirmcore/api-client";
import {
    buyProduct,
    createClient,
    defaultTransport,
    listProducts,
    listTradingAccounts,
    signUpWithEmailAndPassword,
} from "@propfirmcore/api-client";
import type { Ruleset } from "@propfirmcore/contracts/firm";
import {
    productFromWire,
    productViewSchema,
} from "@propfirmcore/contracts/firm";
import type { MockBook } from "@propfirmcore/mock-broker";
import {
    makeIngestClient,
    postFill,
    postSnapshot,
    seedBooks,
} from "@propfirmcore/mock-broker";
import { z } from "zod";
import { env } from "./env.ts";
import { log } from "./logger.ts";
import type { Behavior, Path, Step } from "./path.ts";
import { addMs, behaviors, planPath } from "./path.ts";

const originTs = "2026-01-15T16:00:00.000Z";
const here = dirname(fileURLToPath(import.meta.url));
const self = fileURLToPath(import.meta.url);
const defaultProfile = resolve(here, "../profiles/default.json");
const durationRe = /^(?<n>\d+)(?<unit>ms|s|m|h)$/u;

const profileSchema = z.object({
    baseUrl: z.string().min(1),
    productId: z.string().min(1),
    accounts: z.number().int().positive(),
    rps: z.number().positive(),
    duration: z.string().regex(durationRe),
    mix: z
        .array(
            z.object({
                behavior: z.enum(behaviors),
                weight: z.number().positive(),
            })
        )
        .min(1),
});

type Profile = z.infer<typeof profileSchema>;

interface Book {
    behavior: Behavior;
    lastBalance: number;
    lastEquity: number;
    lastTs: string;
    mock: MockBook;
    queue: Step[];
}

interface WorkerStart {
    apiKey: string;
    baseUrl: string;
    books: Book[];
    durationMs: number;
    rps: number;
}

interface Progress {
    accepted: number;
    errors: number;
    inFlight: number;
}

function die(msg: string): never {
    log.error(msg);
    process.exit(1);
}

function flag(name: string): string | undefined {
    const i = process.argv.indexOf(name);
    if (i === -1) {
        return undefined;
    }
    return process.argv[i + 1];
}

function parseDuration(s: string): number {
    const groups = durationRe.exec(s)?.groups;
    if (!groups) {
        throw new Error(`bad duration: ${s}`);
    }
    const mult = { ms: 1, s: 1000, m: 60_000, h: 3_600_000 } as const;
    return Number(groups.n) * mult[groups.unit as keyof typeof mult];
}

function pickBehavior(mix: Profile["mix"]): Behavior {
    const total = mix.reduce((s, x) => s + x.weight, 0);
    let r = Math.random() * total;
    for (const x of mix) {
        r -= x.weight;
        if (r <= 0) {
            return x.behavior;
        }
    }
    return (mix.at(-1) ?? mix[0]).behavior;
}

function cookieJar() {
    const bag = new Map<string, string>();
    return {
        header() {
            return [...bag.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
        },
        store(res: Response) {
            for (const raw of res.headers.getSetCookie()) {
                const [nv] = raw.split(";", 1);
                const eq = nv.indexOf("=");
                if (eq > 0) {
                    bag.set(nv.slice(0, eq).trim(), nv.slice(eq + 1));
                }
            }
        },
    };
}

function nextStep(book: Book): Step {
    const s = book.queue.shift();
    if (s) {
        return s;
    }
    book.lastTs = addMs(book.lastTs, 1);
    return {
        kind: "snapshot",
        equity: book.lastEquity,
        balance: book.lastBalance,
        ts: book.lastTs,
    };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function makeClient(
    baseUrl: string,
    apiKey: string,
    jar?: ReturnType<typeof cookieJar>,
    bearer?: { token?: string }
) {
    return createClient({
        baseURL: `${baseUrl}/v1`,
        transport: async (request) => {
            const headers: Record<string, string> = {
                ...request.headers,
                Origin: baseUrl,
            };
            const cookie = jar?.header();
            if (cookie) {
                headers.cookie = cookie;
            }
            // Ingest takes the Broker key as bearer; the rest, the session.
            const ingest = new URL(request.url).pathname.startsWith(
                "/v1/ingest/"
            );
            const token = ingest ? apiKey : bearer?.token;
            if (token) {
                headers.Authorization = `Bearer ${token}`;
            }
            const result = await defaultTransport({ ...request, headers });
            jar?.store(result.response);
            return result;
        },
    });
}

function shard<T>(items: T[], n: number): T[][] {
    const out: T[][] = Array.from({ length: n }, () => []);
    for (let i = 0; i < items.length; i += 1) {
        out[i % n].push(items[i]);
    }
    return out.filter((s) => s.length > 0);
}

async function send(client: ClientInstance, book: Book, step: Step) {
    if (step.kind === "snapshot") {
        book.mock.account = {
            ...book.mock.account,
            equity: step.equity,
            balance: step.balance,
        };
        const status = await postSnapshot(client, book.mock, step.ts);
        return status === 202;
    }
    if (book.mock.frozen) {
        return true;
    }
    const status = await postFill(client, book.mock, step.ts);
    return status === 202 || status === 409;
}

async function runIngest(
    client: ClientInstance,
    books: Book[],
    rps: number,
    durationMs: number,
    onProgress: (p: Progress) => void
): Promise<Progress> {
    const start = Date.now();
    const end = start + durationMs;
    const progress: Progress = { accepted: 0, errors: 0, inFlight: 0 };
    let sent = 0;
    let rr = 0;
    const busy = new Set<string>();

    function pick(): Book | undefined {
        for (let tries = books.length; tries > 0; tries -= 1) {
            const b = books[rr % books.length];
            rr += 1;
            if (b && !busy.has(b.mock.account.id)) {
                return b;
            }
        }
        return undefined;
    }

    const ticks = setInterval(() => onProgress({ ...progress }), 1000);

    while (Date.now() < end) {
        const elapsed = Date.now() - start;
        const target = Math.floor((elapsed * rps) / 1000);
        while (sent < target && Date.now() < end) {
            const book = pick();
            if (!book) {
                break;
            }
            sent += 1;
            busy.add(book.mock.account.id);
            progress.inFlight += 1;
            const step = nextStep(book);
            void send(client, book, step)
                .then((ok) => {
                    if (ok) {
                        progress.accepted += 1;
                    } else {
                        progress.errors += 1;
                    }
                })
                .catch(() => {
                    progress.errors += 1;
                })
                .finally(() => {
                    progress.inFlight -= 1;
                    busy.delete(book.mock.account.id);
                });
        }
        // biome-ignore lint/performance/noAwaitInLoops: pacing tick; each pass must wait before the next
        await sleep(5);
    }
    while (progress.inFlight > 0) {
        // biome-ignore lint/performance/noAwaitInLoops: polls until in-flight sends drain
        await sleep(10);
    }
    clearInterval(ticks);
    onProgress({ ...progress });
    return progress;
}

async function workerMain() {
    const start = await new Promise<WorkerStart>((settle) => {
        process.once("message", (msg) => settle(msg as WorkerStart));
    });
    const client = makeIngestClient(start.baseUrl, start.apiKey);
    const result = await runIngest(
        client,
        start.books,
        start.rps,
        start.durationMs,
        (p) => process.send?.({ type: "progress", ...p })
    );
    process.send?.({ type: "done", ...result });
}

function spawnWorker(payload: WorkerStart): {
    done: Promise<Progress>;
    progress: Progress;
} {
    const progress: Progress = { accepted: 0, errors: 0, inFlight: 0 };
    const child = fork(self, [], {
        execArgv: process.execArgv,
        env: { ...process.env, INGEST_LOAD_WORKER: "1" },
    }) as unknown as {
        on: ((
            event: "message",
            cb: (msg: { type: string } & Progress) => void
        ) => void) &
            ((event: "exit", cb: (code: number | null) => void) => void) &
            ((event: "error", cb: (err: Error) => void) => void);
        send: (msg: WorkerStart) => boolean;
    };
    const done = new Promise<Progress>((settle, reject) => {
        child.on("message", (msg) => {
            progress.accepted = msg.accepted;
            progress.errors = msg.errors;
            progress.inFlight = msg.inFlight;
            if (msg.type === "done") {
                settle(progress);
            }
        });
        child.on("exit", (code) => {
            if (code && code !== 0) {
                reject(new Error(`worker exit ${code}`));
            }
        });
        child.on("error", reject);
    });
    child.send(payload);
    return { done, progress };
}

async function pollStatus(
    client: ClientInstance,
    status: Record<"active" | "passed" | "failed", number>
) {
    const { data } = await listTradingAccounts({
        client,
        throwOnError: false,
        query: { page: 1, pageSize: 100 },
    });
    if (!data) {
        return;
    }
    status.active = 0;
    status.passed = 0;
    status.failed = 0;
    for (const a of data.data) {
        status[a.status] += 1;
    }
    let page = 2;
    let seen = data.data.length;
    while (seen < data.total) {
        // biome-ignore lint/performance/noAwaitInLoops: pages until a short page; the total is only known as we go
        const next = await listTradingAccounts({
            client,
            throwOnError: false,
            query: { page, pageSize: 100 },
        });
        if (!next.data?.data.length) {
            break;
        }
        for (const a of next.data.data) {
            status[a.status] += 1;
        }
        seen += next.data.data.length;
        page += 1;
    }
}

async function buyBooks(
    client: ClientInstance,
    profile: Profile,
    target: {
        brokerId: string;
        productId: string;
        ruleset: Ruleset;
        startBalance: number;
    }
): Promise<{ assigned: Record<Behavior, number>; books: Book[] }> {
    const assigned: Record<Behavior, number> = {
        passEval: 0,
        blowMaxDd: 0,
        blowDailyDd: 0,
    };
    const books: Book[] = [];
    for (let i = 0; i < profile.accounts; i += 1) {
        // biome-ignore lint/performance/noAwaitInLoops: buy one at a time so a failure stops before buying more
        const bought = await buyProduct({
            client,
            throwOnError: false,
            path: { id: target.productId },
            headers: { "idempotency-key": crypto.randomUUID() },
            body: { brokerId: target.brokerId },
        });
        if (bought.error || !bought.data) {
            die(`buy failed: ${JSON.stringify(bought.error)}`);
        }
        const acc = z
            .object({ id: z.string() })
            .safeParse(bought.data.tradingAccount);
        if (!acc.success) {
            die("buy returned no trading account");
        }
        const seeded = await seedBooks(client, [acc.data.id]).catch((err) =>
            die(String(err))
        );
        const mock = seeded.get(acc.data.id);
        if (!mock) {
            die(`seed ${acc.data.id} missing`);
        }
        const behavior = pickBehavior(profile.mix);
        assigned[behavior] += 1;
        const path: Path = planPath({
            behavior,
            startBalance: target.startBalance,
            ruleset: target.ruleset,
            originTs,
        });
        books.push({
            mock,
            behavior,
            queue: path.steps,
            lastEquity: path.lastEquity,
            lastBalance: path.lastBalance,
            lastTs: path.lastTs,
        });
    }
    return { assigned, books };
}

async function main() {
    const profilePath = resolve(flag("--profile") ?? defaultProfile);
    const profile = profileSchema.parse(
        JSON.parse(readFileSync(profilePath, "utf8")) as unknown
    );
    const durationMs = parseDuration(profile.duration);
    const apiKey = env.MOCK_INGEST_KEY;
    const jar = cookieJar();
    const bearer: { token?: string } = {};
    const client = makeClient(profile.baseUrl, apiKey, jar, bearer);

    const health = await fetch(`${profile.baseUrl}/health`);
    if (!health.ok) {
        die(`api down: ${health.status}`);
    }

    const email = `load-${Date.now()}@example.com`;
    const signed = await signUpWithEmailAndPassword({
        client,
        throwOnError: false,
        body: { name: "load", email, password: "password12" },
    });
    if (signed.error || !signed.data) {
        die(`signup failed: ${JSON.stringify(signed.error)}`);
    }
    if (signed.data.token) {
        bearer.token = signed.data.token;
    }

    const listed = await listProducts({ client, throwOnError: false });
    if (listed.error || !listed.data) {
        die(`products failed: ${JSON.stringify(listed.error)}`);
    }
    // Phase money is minor units on the wire; paths plan in major units.
    const products = z
        .array(productViewSchema)
        .parse(listed.data.data)
        .map((p) => productFromWire(p, p.currency));
    const product = products.find((p) => p.id === profile.productId);
    if (!product) {
        die(`unknown product ${profile.productId}`);
    }
    const [phase] = product.phases;
    if ((phase.fee ?? 0) !== 0) {
        die(`product ${product.id} fee is not 0`);
    }
    const brokerId = product.brokers[0]?.id;
    if (!brokerId) {
        die(`product ${product.id} has no broker`);
    }
    const { ruleset } = phase;
    const { assigned, books } = await buyBooks(client, profile, {
        productId: product.id,
        brokerId,
        ruleset,
        startBalance: phase.balance,
    });

    const want = Number(flag("--workers") ?? availableParallelism());
    if (!Number.isInteger(want) || want < 1) {
        die("bad --workers");
    }
    const workers = Math.max(1, Math.min(want, books.length));
    const slices = shard(books, workers);
    const rpsEach = profile.rps / slices.length;

    const status = { active: 0, passed: 0, failed: 0 };
    const stopPolling = new AbortController();
    const poll = (async () => {
        while (!stopPolling.signal.aborted) {
            // biome-ignore lint/performance/noAwaitInLoops: one status poll per second, in sequence
            await pollStatus(client, status);
            await sleep(1000);
        }
    })();

    const start = Date.now();
    const kids = slices.map((slice) =>
        spawnWorker({
            baseUrl: profile.baseUrl,
            apiKey,
            rps: rpsEach,
            durationMs,
            books: slice,
        })
    );

    const ticks = setInterval(() => {
        const s = Math.floor((Date.now() - start) / 1000);
        let accepted = 0;
        let errors = 0;
        let inFlight = 0;
        for (const k of kids) {
            accepted += k.progress.accepted;
            errors += k.progress.errors;
            inFlight += k.progress.inFlight;
        }
        process.stderr.write(
            `ingest-load ${s}s workers=${kids.length} 202=${accepted} err=${errors} in-flight=${inFlight} active=${status.active} passed=${status.passed} failed=${status.failed}\n`
        );
    }, 1000);

    const results = await Promise.all(kids.map((k) => k.done));
    clearInterval(ticks);
    stopPolling.abort();
    await poll;

    let accepted = 0;
    let errors = 0;
    for (const r of results) {
        accepted += r.accepted;
        errors += r.errors;
    }

    const summary = {
        ok: errors === 0,
        durationMs: Date.now() - start,
        workers: kids.length,
        accepted,
        errors,
        assigned,
        status,
    };
    console.log(JSON.stringify(summary));
    if (errors > 0) {
        process.exit(1);
    }
}

if (env.INGEST_LOAD_WORKER === "1") {
    await workerMain();
} else {
    await main();
}
