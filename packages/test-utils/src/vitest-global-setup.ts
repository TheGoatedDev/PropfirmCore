import type { ChildProcess } from "node:child_process";
import { spawn } from "node:child_process";
import type { TestProject } from "vitest/node";
import { apiPort, migrate, startInfra, testAppEnv } from "./infra.ts";

export async function waitHealth(port = apiPort): Promise<void> {
    for (let i = 0; i < 120; i += 1) {
        try {
            // biome-ignore lint/performance/noAwaitInLoops: retry until the API answers, up to 120 tries
            const res = await fetch(`http://localhost:${port}/health`);
            if (res.ok) {
                return;
            }
        } catch {
            // not up yet
        }
        await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error("api did not start");
}

export function run(
    script: string,
    env: NodeJS.ProcessEnv,
    stdio: "inherit" | ["ignore", "pipe", "inherit"] = "inherit"
): ChildProcess {
    return spawn("pnpm", ["--filter", "@propfirmcore/api", script], {
        env,
        stdio,
        detached: true,
    });
}

export async function waitWorker(child: ChildProcess): Promise<void> {
    await new Promise<void>((resolve, reject) => {
        let done = false;
        const t = setTimeout(() => {
            if (done) {
                return;
            }
            done = true;
            reject(new Error("worker did not start"));
        }, 120_000);
        let buf = "";
        child.stdout?.on("data", (chunk: Buffer) => {
            const s = String(chunk);
            process.stdout.write(s);
            buf += s;
            if (!done && buf.includes("worker ready")) {
                done = true;
                clearTimeout(t);
                resolve();
            }
        });
        child.on("exit", (code) => {
            if (done) {
                return;
            }
            done = true;
            clearTimeout(t);
            reject(new Error(`worker exited ${code}`));
        });
    });
}

export function killTree(child: ChildProcess) {
    if (child.pid === undefined) {
        return;
    }
    try {
        process.kill(-child.pid, "SIGKILL");
    } catch {
        child.kill("SIGKILL");
    }
}

export async function setup(project: TestProject) {
    const infra = await startInfra();
    migrate(infra.databaseUrl);
    // Typed for tests in apps/api/src/provided-context.d.ts; tsgo does not see
    // that augmentation from here.
    (project.provide as (key: "databaseUrl", value: string) => void)(
        "databaseUrl",
        infra.databaseUrl
    );
    (project.provide as (key: "mailUrl", value: string) => void)(
        "mailUrl",
        infra.mailUrl
    );
    const env = {
        ...process.env,
        ...testAppEnv,
        DATABASE_URL: infra.databaseUrl,
        NATS_URL: infra.natsUrl,
        SMTP_URL: infra.smtpUrl,
    };
    const api = run("start", env);
    await waitHealth();
    const worker = run("start:worker", env, ["ignore", "pipe", "inherit"]);
    await waitWorker(worker);
    return async () => {
        killTree(api);
        killTree(worker);
        await infra.stop();
    };
}
