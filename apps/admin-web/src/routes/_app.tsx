import { isStaff } from "@propfirmcore/access";
import { getMeQueryKey } from "@propfirmcore/api-client";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { AppLayout } from "@/features/shell/app-layout.tsx";
import { loadMe } from "@/lib/api.ts";

export const Route = createFileRoute("/_app")({
    // Runs on the server for the first request: redirects before any HTML.
    ssr: "data-only",
    beforeLoad: async ({ context }) => {
        const me = await context.queryClient.query({
            queryKey: getMeQueryKey(),
            queryFn: loadMe,
            staleTime: "static",
        });
        if (!(me && isStaff(me.permissions))) {
            throw redirect({ to: "/signin" });
        }
        return { me };
    },
    pendingComponent: Pending,
    component: AppLayout,
});

function Pending() {
    return <p>Loading</p>;
}
