import http from "node:http";

/** Where infra/Caddyfile sends a request: /api to the API (prefix stripped), the rest to the web app. */
export function edgeRoute(
    url: string,
    ports: { api: number; web: number },
): { port: number; path: string } {
    if (url === "/api" || url.startsWith("/api/") || url.startsWith("/api?")) {
        const rest = url.slice(4);
        return {
            port: ports.api,
            path: rest.startsWith("/") ? rest : `/${rest}`,
        };
    }
    return { port: ports.web, path: url };
}

/** A local stand-in for Caddy, so e2e runs the built apps the way production does. */
export function startEdge(listen: number, ports: { api: number; web: number }) {
    return http
        .createServer((req, res) => {
            const { port, path } = edgeRoute(req.url ?? "/", ports);
            const upstream = http.request(
                {
                    host: "localhost",
                    port,
                    path,
                    method: req.method,
                    headers: req.headers,
                },
                (up) => {
                    res.writeHead(up.statusCode ?? 502, up.headers);
                    up.pipe(res);
                },
            );
            upstream.on("error", () => {
                res.writeHead(502).end();
            });
            req.pipe(upstream);
        })
        .listen(listen);
}
