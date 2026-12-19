// Bundles the Start servers' OTel setup into one CJS file (the runtime image
// holds only .output). Usage: node bundle-start.mjs <outfile>
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

await build({
    entryPoints: [
        fileURLToPath(
            new URL("../src/start-instrumentation.ts", import.meta.url),
        ),
    ],
    outfile: process.argv[2],
    bundle: true,
    platform: "node",
    format: "cjs",
    logLevel: "warning",
    // Bundled ESM deps read import.meta.url; CJS has none.
    define: { "import.meta.url": "__import_meta_url" },
    banner: {
        js: 'const __import_meta_url = require("node:url").pathToFileURL(__filename).href;',
    },
});
