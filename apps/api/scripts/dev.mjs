import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL("..", import.meta.url));
const envFile = "../../.env.example";

// Same order as a deploy: migrate, then start. The API never migrates itself.
process.loadEnvFile(new URL(`../${envFile}`, import.meta.url));
execFileSync("pnpm", ["--filter", "@propfirmcore/db", "db:migrate"], {
    stdio: "inherit",
});

const kids = ["src/main.ts", "src/worker.ts"].map((f) =>
    spawn(
        "pnpm",
        [
            "exec",
            "tsx",
            "watch",
            `--env-file=${envFile}`,
            "--import",
            "./src/instrumentation.ts",
            f,
        ],
        {
            cwd,
            stdio: "inherit",
        }
    )
);

function stop() {
    for (const k of kids) {
        k.kill();
    }
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
await Promise.race(kids.map((k) => new Promise((r) => k.on("exit", r))));
stop();
