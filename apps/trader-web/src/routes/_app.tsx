import { errorMessage, getMeQueryKey, signOut } from "@propfirmcore/api-client";
import { Alert, AlertTitle } from "@propfirmcore/ui/components/alert";
import { AppShell, SidebarItem } from "@propfirmcore/ui/components/app-shell";
import { useQueryClient } from "@tanstack/react-query";
import {
    createFileRoute,
    Link,
    Outlet,
    redirect,
    useMatches,
    useNavigate,
} from "@tanstack/react-router";
import { Building2, House, ShieldAlert } from "lucide-react";
import { useUi } from "@/hooks/use-ui.ts";
import { fetchMe } from "@/lib/api.ts";

export const Route = createFileRoute("/_app")({
    beforeLoad: async ({ context }) => {
        const me = await context.queryClient.query({
            queryKey: getMeQueryKey(),
            queryFn: fetchMe,
            staleTime: "static",
        });
        if (!me) throw redirect({ to: "/signin" });
        return { me };
    },
    pendingComponent: Pending,
    component: App,
});

function Pending() {
    return <p>Loading</p>;
}

function App() {
    const { me } = Route.useRouteContext();
    const error = useUi((s) => s.error);
    const setError = useUi((s) => s.setError);
    const qc = useQueryClient();
    const navigate = useNavigate();
    const matches = useMatches();

    const crumbs = matches
        .filter((m) => m.staticData.crumb)
        .map((m) => ({
            label: m.staticData.crumb ?? "",
            to: m.pathname,
        }));

    async function handleSignOut() {
        await qc.cancelQueries({ queryKey: getMeQueryKey() });
        const { error } = await signOut({ body: {}, throwOnError: false });
        if (error) {
            setError(errorMessage(error, "Sign out failed"));
            return;
        }
        qc.setQueryData(getMeQueryKey(), null);
        await navigate({ to: "/signin" });
    }

    return (
        <AppShell
            title="Trader"
            user={me}
            error={error}
            onSignOut={() => void handleSignOut()}
            logo={
                <Link
                    to="/"
                    className="flex items-center gap-2 text-lg font-semibold"
                >
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand text-brand-foreground">
                        <Building2 className="size-5" />
                    </span>
                    <span>Trader</span>
                </Link>
            }
            sidebar={
                <nav aria-label="Main" className="space-y-1">
                    <Link
                        to="/"
                        activeOptions={{ exact: true }}
                        className="block rounded-lg px-2 py-1.5 text-sm hover:bg-muted"
                    >
                        <SidebarItem icon={<House />}>Home</SidebarItem>
                    </Link>
                </nav>
            }
            crumbs={crumbs}
            onCrumb={(to) => void navigate({ to })}
        >
            {me.kyc && !me.kycVerified ? (
                <Alert variant="warning" data-testid="kyc-banner">
                    <ShieldAlert aria-hidden />
                    <AlertTitle>KYC required</AlertTitle>
                </Alert>
            ) : null}
            <Outlet />
        </AppShell>
    );
}
