import { getMeQueryKey } from "@propfirmcore/api-client";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { GuestLayout } from "@/features/auth/guest-layout.tsx";
import { fetchMe } from "@/lib/api.ts";

export const Route = createFileRoute("/_guest")({
    beforeLoad: async ({ context }) => {
        const me = await context.queryClient.query({
            queryKey: getMeQueryKey(),
            queryFn: fetchMe,
            staleTime: "static",
        });
        if (me) throw redirect({ to: "/" });
    },
    pendingComponent: Pending,
    component: GuestLayout,
});

function Pending() {
    return <p>Loading</p>;
}
