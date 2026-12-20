import { hasPermission } from "@propfirmcore/access";
import { errorMessage, getMeQueryKey, signOut } from "@propfirmcore/api-client";
import type { Action, Resource } from "@propfirmcore/contracts/roles";
import { AppShell, SidebarItem } from "@propfirmcore/ui/components/app-shell";
import {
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
import {
    Building2,
    Cable,
    CreditCard,
    Handshake,
    House,
    Landmark,
    Package,
    Palette,
    ShieldCheck,
    Users,
    Wallet,
} from "lucide-react";
import { useCallback } from "react";
import { useUi } from "@/hooks/use-ui.ts";

const route = getRouteApi("/_app");

export function AppLayout() {
    const { me } = route.useRouteContext();
    const error = useUi((s) => s.error);
    const setError = useUi((s) => s.setError);
    const qc = useQueryClient();
    const navigate = useNavigate();
    const matches = useMatches();
    const can = <R extends Resource>(resource: R, action: Action<R>) =>
        hasPermission(me.permissions, resource, action);
    const brand = useBrand();
    const name = brand ? `${brand.name} Admin` : "Admin";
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
    const onCrumb = useCallback(
        (to: string) => void navigate({ to }),
        [navigate]
    );
    const onSignOut = useCallback(() => void handleSignOut(), [handleSignOut]);
    const logoLabel = brand?.logoUrl ? "Admin" : name;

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
                    <span className="shrink-0">{logoLabel}</span>
                </Link>
            }
            onCrumb={onCrumb}
            onSignOut={onSignOut}
            sidebar={
                <nav aria-label="Main" className="space-y-1">
                    <Link
                        activeOptions={{ exact: true }}
                        className="hover:bg-muted block rounded-lg px-2 py-1.5 text-sm"
                        data-testid="nav-home"
                        to="/"
                    >
                        <SidebarItem icon={<House />}>Home</SidebarItem>
                    </Link>
                    {can("firm", "read") && (
                        <Link
                            activeOptions={{ exact: true }}
                            className="hover:bg-muted block rounded-lg px-2 py-1.5 text-sm"
                            data-testid="nav-firm"
                            to="/firm"
                        >
                            <SidebarItem icon={<Building2 />}>Firm</SidebarItem>
                        </Link>
                    )}
                    {can("firm", "read") && (
                        <Link
                            className="hover:bg-muted block rounded-lg px-2 py-1.5 text-sm"
                            data-testid="nav-branding"
                            to="/firm/branding"
                        >
                            <SidebarItem icon={<Palette />}>
                                Branding
                            </SidebarItem>
                        </Link>
                    )}
                    {can("firm", "read") && (
                        <Link
                            className="hover:bg-muted block rounded-lg px-2 py-1.5 text-sm"
                            data-testid="nav-brokers"
                            to="/brokers"
                        >
                            <SidebarItem icon={<Cable />}>Brokers</SidebarItem>
                        </Link>
                    )}
                    {can("firm", "read") && (
                        <Link
                            className="hover:bg-muted block rounded-lg px-2 py-1.5 text-sm"
                            data-testid="nav-products"
                            to="/products"
                        >
                            <SidebarItem icon={<Package />}>
                                Products
                            </SidebarItem>
                        </Link>
                    )}
                    {can("payment", "list") && (
                        <Link
                            className="hover:bg-muted block rounded-lg px-2 py-1.5 text-sm"
                            data-testid="nav-payments"
                            to="/payments"
                        >
                            <SidebarItem icon={<CreditCard />}>
                                Payments
                            </SidebarItem>
                        </Link>
                    )}
                    {can("payout", "list") && (
                        <Link
                            className="hover:bg-muted block rounded-lg px-2 py-1.5 text-sm"
                            data-testid="nav-payouts"
                            to="/payouts"
                        >
                            <SidebarItem icon={<Landmark />}>
                                Payouts
                            </SidebarItem>
                        </Link>
                    )}
                    {can("affiliate", "list") && (
                        <Link
                            className="hover:bg-muted block rounded-lg px-2 py-1.5 text-sm"
                            data-testid="nav-affiliates"
                            to="/affiliates"
                        >
                            <SidebarItem icon={<Handshake />}>
                                Affiliates
                            </SidebarItem>
                        </Link>
                    )}
                    {can("tradingAccount", "list") && (
                        <Link
                            className="hover:bg-muted block rounded-lg px-2 py-1.5 text-sm"
                            data-testid="nav-trading-accounts"
                            to="/trading-accounts"
                        >
                            <SidebarItem icon={<Wallet />}>
                                Trading accounts
                            </SidebarItem>
                        </Link>
                    )}
                    {can("user", "list") && (
                        <Link
                            className="hover:bg-muted block rounded-lg px-2 py-1.5 text-sm"
                            data-testid="nav-users"
                            to="/users"
                        >
                            <SidebarItem icon={<Users />}>Users</SidebarItem>
                        </Link>
                    )}
                    <Link
                        className="hover:bg-muted block rounded-lg px-2 py-1.5 text-sm"
                        data-testid="nav-roles"
                        to="/roles"
                    >
                        <SidebarItem icon={<ShieldCheck />}>Roles</SidebarItem>
                    </Link>
                </nav>
            }
            title={name}
            user={me}
        >
            <Outlet />
        </AppShell>
    );
}
