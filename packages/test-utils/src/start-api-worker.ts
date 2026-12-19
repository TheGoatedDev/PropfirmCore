import { spawn } from "node:child_process";
import { migrate, startInfra, testAppEnv } from "./infra.ts";

const infra = await startInfra();
migrate(infra.databaseUrl);
const env = {
    ...process.env,
    ...testAppEnv,
    DATABASE_URL: infra.databaseUrl,
    NATS_URL: infra.natsUrl,
    SMTP_URL: infra.smtpUrl,
};

function run(script: string) {
    const child = spawn("pnpm", ["--filter", "@propfirmcore/api", script], {
        env,
        stdio: "inherit",
    });
    child.on("exit", (code) => {
        if (code) {
            process.exit(code);
        }
    });
}

run("start");
run("start:worker");
