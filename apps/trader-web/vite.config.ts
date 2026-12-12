import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
    resolve: { tsconfigPaths: true },
    plugins: [tanstackRouter({ target: "react" }), react(), tailwindcss()],
    server: {
        port: Number(process.env.TRADER_WEB_PORT ?? 5173),
        proxy: {
            "/api": {
                target: `http://localhost:${process.env.API_PORT ?? 3000}`,
                rewrite: (p) => p.replace(/^\/api/, ""),
            },
        },
    },
});
