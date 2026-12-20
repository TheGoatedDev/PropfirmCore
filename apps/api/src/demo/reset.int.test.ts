import { execFile } from "node:child_process";
import { createServer } from "node:net";
import {
    migrate,
    startInfra,
    testAppEnv,
} from "@propfirmcore/test-utils/infra";
import {
    killTree,
    run,
    waitHealth,
    waitWorker,
} from "@propfirmcore/test-utils/vitest-global-setup";
import { afterAll, beforeAll, expect, it as test } from "vitest";

// Its own Postgres, NATS, API and worker: the reset wipes every table.
// A port the OS hands out, so a parallel run elsewhere cannot hold it.
const port = await new Promise<string>((resolve) => {
    const probe = createServer().listen(0, () => {
        const { port: free } = probe.address() as { port: number };
        probe.close(() => resolve(String(free)));
    });
});
const origin = `http://localhost:${port}`;
const base = `${origin}/v1`;
let env: NodeJS.ProcessEnv;
// Unset if beforeAll fails before starting the processes.
let stop: (() => Promise<void>) | undefined;

beforeAll(async () => {
    const infra = await startInfra();
    migrate(infra.databaseUrl);
    env = {
        ...process.env,
        ...testAppEnv,
        PORT: port,
        BETTER_AUTH_URL: origin,
        CORS_ORIGINS: origin,
        DATABASE_URL: infra.databaseUrl,
        NATS_URL: infra.natsUrl,
    };
    const api = run("start", env);
    await waitHealth(port);
    const worker = run("start:worker", env, ["ignore", "pipe", "inherit"]);
    await waitWorker(worker);
    stop = async () => {
        killTree(api);
        killTree(worker);
        await infra.stop();
    };
}, 180_000);
afterAll(() => stop?.());

// Async on purpose: a blocked event loop leaves dead keep-alive sockets behind.
function reset(extra: NodeJS.ProcessEnv = {}) {
    return new Promise<{ status: number; stdout: string; stderr: string }>(
        (resolve) => {
            execFile(
                "pnpm",
                ["--filter", "@propfirmcore/api", "demo:reset"],
                { env: { ...env, ...extra }, encoding: "utf8" },
                (err, stdout, stderr) =>
                    resolve({
                        status: err ? Number(err.code ?? 1) : 0,
                        stdout,
                        stderr,
                    })
            );
        }
    );
}

async function signIn(email: string, password: string) {
    const res = await fetch(`${base}/auth/sign-in/email`, {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
    });
    const cookie = res.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; ");
    return { ok: res.ok, cookie };
}

async function get<T>(path: string, cookie: string): Promise<T> {
    const res = await fetch(`${base}${path}`, { headers: { origin, cookie } });
    // biome-ignore lint/suspicious/noMisplacedAssertion: test helper, only called inside test bodies
    expect(res.ok, `${path}: ${res.status}`).toBe(true);
    return res.json() as Promise<T>;
}

interface Page<T> {
    data: T[];
}
interface Account {
    id: string;
    phaseIndex: number;
    status: string;
    userId: string;
}

async function shape() {
    const admin = await signIn("admin@example.com", "changeme");
    // biome-ignore lint/suspicious/noMisplacedAssertion: test helper, only called inside test bodies
    expect(admin.ok).toBe(true);
    const users = await get<Page<{ email: string }>>(
        "/users?limit=100",
        admin.cookie
    );
    const accounts = await get<Page<Account>>(
        "/trading-accounts?limit=100",
        admin.cookie
    );
    const payments = await get<Page<{ status: string }>>(
        "/payments?limit=100",
        admin.cookie
    );
    const payouts = await get<Page<{ status: string }>>(
        "/payouts?limit=100",
        admin.cookie
    );
    const breaches = await Promise.all(
        accounts.data.map((a) =>
            get<Page<{ severity?: string }>>(
                `/trading-accounts/${a.id}/breaches`,
                admin.cookie
            ).then((b) => b.data.length)
        )
    );
    return {
        users: users.data.map((u) => u.email).sort(),
        accounts: accounts.data
            .map((a) => `${a.status}:${a.phaseIndex}`)
            .sort(),
        pendingPayments: payments.data.filter((p) => p.status === "pending")
            .length,
        pendingPayouts: payouts.data.filter((p) => p.status === "pending")
            .length,
        withBreaches: breaches.filter((n) => n > 0).length,
    };
}

test("refuses without DEMO_RESET=enabled and changes nothing", async () => {
    const before = await shape();
    const out = await reset({ DEMO_RESET: undefined });
    expect(out.status).not.toBe(0);
    expect(out.stderr + out.stdout).toContain("DEMO_RESET");
    expect(await shape()).toEqual(before);
}, 60_000);

test("wipes and reseeds the demo set, the same every run", async () => {
    // Junk that the reset must remove.
    await fetch(`${base}/auth/sign-up/email`, {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify({
            name: "Junk",
            email: "junk@example.com",
            password: "password12",
        }),
    });

    const first = await reset({ DEMO_RESET: "enabled" });
    expect(first.status, first.stderr + first.stdout).toBe(0);
    const seeded = await shape();
    expect(seeded.users).not.toContain("junk@example.com");
    expect(seeded.users).toContain("demo@example.com");
    expect(seeded.users).toHaveLength(4); // admin + 3 traders
    // active eval, funded, failed eval, warned eval.
    expect(seeded.accounts).toEqual([
        "active:0",
        "active:0",
        "active:1",
        "failed:0",
    ]);
    expect(seeded.pendingPayments).toBe(1);
    expect(seeded.pendingPayouts).toBe(1);
    // Only the weekend warning: a drawdown fail is a status, not a breach.
    expect(seeded.withBreaches).toBe(1);

    const demo = await signIn("demo@example.com", "demo-trader");
    expect(demo.ok).toBe(true);
    const mine = await get<Page<Account>>("/trading-accounts", demo.cookie);
    expect(mine.data.map((a) => a.phaseIndex).sort()).toEqual([0, 1]);

    const again = await reset({ DEMO_RESET: "enabled" });
    expect(again.status, again.stderr + again.stdout).toBe(0);
    expect(await shape()).toEqual(seeded);
}, 180_000);
