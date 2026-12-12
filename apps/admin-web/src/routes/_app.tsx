import { isStaff } from "@propfirmcore/access";
import { getMeQueryKey } from "@propfirmcore/api-client";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { AppLayout } from "@/features/shell/app-layout.tsx";
import { fetchMe } from "@/lib/api.ts";

export const Route = createFileRoute("/_app")({
    beforeLoad: async ({ context }) => {
        const me = await context.queryClient.query({
            queryKey: getMeQueryKey(),
            queryFn: fetchMe,
            staleTime: "static",
        });
        if (!me || !isStaff(me.permissions)) {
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
