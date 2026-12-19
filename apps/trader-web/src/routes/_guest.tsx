import { getMeQueryKey } from "@propfirmcore/api-client";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { GuestLayout } from "@/features/auth/guest-layout.tsx";
import { loadMe } from "@/lib/api.ts";

export const Route = createFileRoute("/_guest")({
    // Runs on the server for the first request: redirects before any HTML.
    ssr: "data-only",
    beforeLoad: async ({ context }) => {
        const me = await context.queryClient.query({
            queryKey: getMeQueryKey(),
            queryFn: loadMe,
            staleTime: "static",
        });
        if (me) {
            throw redirect({ to: "/" });
        }
    },
    pendingComponent: Pending,
    component: GuestLayout,
});

function Pending() {
    return <p>Loading</p>;
}
