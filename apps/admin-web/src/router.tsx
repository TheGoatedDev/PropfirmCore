import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "@/routeTree.gen.ts";

const basepath = import.meta.env.BASE_URL.replace(/\/$/, "") || undefined;

/** Start calls this once per request on the server and once in the browser. */
export function getRouter() {
    return createRouter({
        routeTree,
        context: { queryClient: new QueryClient() },
        ...(basepath ? { basepath } : {}),
    });
}

declare module "@tanstack/react-router" {
    interface Register {
        router: ReturnType<typeof getRouter>;
    }
    interface StaticDataRouteOption {
        crumb?: string;
    }
}
