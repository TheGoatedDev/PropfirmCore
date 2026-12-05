import { isStaff } from "@propfirmcore/access";
import { getMeQueryKey } from "@propfirmcore/api-client";
import { Alert, AlertDescription } from "@propfirmcore/ui/components/alert";
import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { useUi } from "@/hooks/use-ui.ts";
import { fetchMe } from "@/lib/api.ts";

export const Route = createFileRoute("/_guest")({
    beforeLoad: async ({ context }) => {
        const me = await context.queryClient.query({
            queryKey: getMeQueryKey(),
            queryFn: fetchMe,
            staleTime: "static",
        });
        if (me && isStaff(me.permissions)) throw redirect({ to: "/" });
        return { me };
    },
    pendingComponent: Pending,
    component: Guest,
});

function Pending() {
    return <p>Loading</p>;
}

function Guest() {
    const { me } = Route.useRouteContext();
    const error = useUi((s) => s.error);
    if (me)
        return (
            <p data-testid="guest-not-admin">
                This account has no admin access.
            </p>
        );
    return (
        <div className="min-h-svh space-y-6 p-6">
            {error ? (
                <Alert>
                    <AlertDescription>{error}</AlertDescription>
                </Alert>
            ) : null}
            <Outlet />
        </div>
    );
}
