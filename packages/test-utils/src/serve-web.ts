// Builds a web app, runs its Start server, and fronts it with the edge proxy.
import { spawn, spawnSync } from "node:child_process";
import { startEdge } from "./edge.ts";

const [, , app] = process.argv;
const listen = Number(process.argv[3]);
const api = Number(process.env.API_PORT ?? 3000);
const web = listen + 1000;
if (!(app && listen)) {
    throw new Error("usage: serve-web <app> <port>");
}

const filter = `@propfirmcore/${app}`;
const build = spawnSync("pnpm", ["--filter", filter, "build"], {
    stdio: "inherit",
});
if (build.status) {
    process.exit(build.status);
}

const server = spawn("pnpm", ["--filter", filter, "start"], {
    env: {
        ...process.env,
        PORT: String(web),
        API_INTERNAL_URL: `http://localhost:${api}`,
    },
    stdio: "inherit",
});
server.on("exit", (code) => process.exit(code ?? 1));
startEdge(listen, { api, web });
