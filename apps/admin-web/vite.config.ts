import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";

const API_PREFIX = /^\/api/u;

export default defineConfig(({ command }) => ({
    // Production serves admin under /admin/ behind Caddy.
    base: process.env.VITE_BASE || "/",
    resolve: { tsconfigPaths: true },
    // Nitro only for the build: in dev its handler answers /api before the proxy.
    plugins: [
        tanstackStart(),
        command === "build" && nitro(),
        react(),
        tailwindcss(),
    ],
    server: {
        port: Number(process.env.ADMIN_WEB_PORT ?? 5174),
        proxy: {
            "/api": {
                target: `http://localhost:${process.env.API_PORT ?? 3000}`,
                rewrite: (p) => p.replace(API_PREFIX, ""),
            },
        },
    },
}));
