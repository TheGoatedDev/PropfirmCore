import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { setupRouterSsrQueryIntegration } from "@tanstack/react-router-ssr-query";
import { routeTree } from "@/routeTree.gen.ts";

const basepath = import.meta.env.BASE_URL.replace(/\/$/u, "") || undefined;

/** Start calls this once per request on the server and once in the browser. */
export function getRouter() {
    const queryClient = new QueryClient();
    const router = createRouter({
        routeTree,
        context: { queryClient },
        ...(basepath ? { basepath } : {}),
    });
    // The server's `me` reaches the browser cache; the root already provides QueryClient.
    setupRouterSsrQueryIntegration({
        router,
        queryClient,
        wrapQueryClient: false,
    });
    return router;
}

declare module "@tanstack/react-router" {
    interface Register {
        router: ReturnType<typeof getRouter>;
    }
    interface StaticDataRouteOption {
        crumb?: string;
    }
}
