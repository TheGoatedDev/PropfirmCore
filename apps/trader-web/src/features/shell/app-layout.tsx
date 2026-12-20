import { errorMessage, getMeQueryKey, signOut } from "@propfirmcore/api-client";
import { AppShell, SidebarItem } from "@propfirmcore/ui/components/app-shell";
import {
    BrandByline,
    BrandFooter,
    BrandLogo,
    useBrand,
    useDocumentTitle,
} from "@propfirmcore/ui/components/brand";
import { useQueryClient } from "@tanstack/react-query";
import {
    getRouteApi,
    Link,
    Outlet,
    useMatches,
    useNavigate,
} from "@tanstack/react-router";
import { House, Landmark, Users } from "lucide-react";
import { useCallback } from "react";
import { KycBanner } from "@/features/kyc/kyc-banner.tsx";
import { useUi } from "@/hooks/use-ui.ts";

const route = getRouteApi("/_app");

export function AppLayout() {
    const { me } = route.useRouteContext();
    const error = useUi((s) => s.error);
    const setError = useUi((s) => s.setError);
    const qc = useQueryClient();
    const navigate = useNavigate();
    const matches = useMatches();

    const brand = useBrand();
    const name = brand?.name ?? "";

    const crumbs = matches
        .filter((m) => m.staticData.crumb)
        .map((m) => ({
            label: m.staticData.crumb ?? "",
            to: m.pathname,
        }));

    useDocumentTitle(crumbs.at(-1)?.label, name);

    const handleSignOut = useCallback(async () => {
        await qc.cancelQueries({ queryKey: getMeQueryKey() });
        const { error: signOutError } = await signOut({
            body: {},
            throwOnError: false,
        });
        if (signOutError) {
            setError(errorMessage(signOutError, "Sign out failed"));
            return;
        }
        qc.setQueryData(getMeQueryKey(), null);
        await navigate({ to: "/signin" });
    }, [qc, setError, navigate]);
    const onSignOut = useCallback(() => void handleSignOut(), [handleSignOut]);
    const onCrumb = useCallback(
        (to: string) => void navigate({ to }),
        [navigate]
    );

    return (
        <AppShell
            crumbs={crumbs}
            error={error}
            logo={
                <Link
                    className="flex min-w-0 items-center gap-2 text-lg font-semibold"
                    to="/"
                >
                    <BrandLogo />
                    <span className={brand?.logoUrl ? "sr-only" : undefined}>
                        {name}
                    </span>
                    <BrandByline className="hidden self-end pb-0.5 sm:inline" />
                </Link>
            }
            onCrumb={onCrumb}
            onSignOut={onSignOut}
            sidebar={
                <nav aria-label="Main" className="space-y-1">
                    <Link
                        activeOptions={{ exact: true }}
                        className="hover:bg-muted block rounded-lg px-2 py-1.5 text-sm"
                        to="/"
                    >
                        <SidebarItem icon={<House />}>Home</SidebarItem>
                    </Link>
                    <Link
                        className="hover:bg-muted block rounded-lg px-2 py-1.5 text-sm"
                        data-testid="nav-payout-destinations"
                        to="/payout-destinations"
                    >
                        <SidebarItem icon={<Landmark />}>
                            Payout destinations
                        </SidebarItem>
                    </Link>
                    {me.affiliates ? (
                        <Link
                            className="hover:bg-muted block rounded-lg px-2 py-1.5 text-sm"
                            data-testid="nav-affiliate"
                            to="/affiliate"
                        >
                            <SidebarItem icon={<Users />}>
                                Affiliate
                            </SidebarItem>
                        </Link>
                    ) : null}
                </nav>
            }
            title={name}
            user={me}
        >
            {/* The return page shows the check itself. */}
            {matches.some((m) => m.routeId === "/_app/kyc/return") ? null : (
                <KycBanner />
            )}
            <Outlet />
            <BrandFooter className="mt-8 border-t pt-4" />
        </AppShell>
    );
}
