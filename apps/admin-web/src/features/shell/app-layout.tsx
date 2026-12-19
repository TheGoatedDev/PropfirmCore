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
    House,
    Landmark,
    Package,
    Palette,
    ShieldCheck,
    Users,
    Wallet,
} from "lucide-react";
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
            title={name}
            user={me}
            error={error}
            onSignOut={() => void handleSignOut()}
            logo={
                <Link
                    to="/"
                    className="flex min-w-0 items-center gap-2 text-lg font-semibold"
                >
                    <BrandLogo />
                    <span className="shrink-0">
                        {brand?.logoUrl ? "Admin" : name}
                    </span>
                </Link>
            }
            sidebar={
                <nav aria-label="Main" className="space-y-1">
                    <Link
                        to="/"
                        activeOptions={{ exact: true }}
                        className="block rounded-lg px-2 py-1.5 text-sm hover:bg-muted"
                        data-testid="nav-home"
                    >
                        <SidebarItem icon={<House />}>Home</SidebarItem>
                    </Link>
                    {can("firm", "read") && (
                        <Link
                            to="/firm"
                            activeOptions={{ exact: true }}
                            className="block rounded-lg px-2 py-1.5 text-sm hover:bg-muted"
                            data-testid="nav-firm"
                        >
                            <SidebarItem icon={<Building2 />}>Firm</SidebarItem>
                        </Link>
                    )}
                    {can("firm", "read") && (
                        <Link
                            to="/firm/branding"
                            className="block rounded-lg px-2 py-1.5 text-sm hover:bg-muted"
                            data-testid="nav-branding"
                        >
                            <SidebarItem icon={<Palette />}>
                                Branding
                            </SidebarItem>
                        </Link>
                    )}
                    {can("firm", "read") && (
                        <Link
                            to="/brokers"
                            className="block rounded-lg px-2 py-1.5 text-sm hover:bg-muted"
                            data-testid="nav-brokers"
                        >
                            <SidebarItem icon={<Cable />}>Brokers</SidebarItem>
                        </Link>
                    )}
                    {can("firm", "read") && (
                        <Link
                            to="/products"
                            className="block rounded-lg px-2 py-1.5 text-sm hover:bg-muted"
                            data-testid="nav-products"
                        >
                            <SidebarItem icon={<Package />}>
                                Products
                            </SidebarItem>
                        </Link>
                    )}
                    {can("payment", "list") && (
                        <Link
                            to="/payments"
                            className="block rounded-lg px-2 py-1.5 text-sm hover:bg-muted"
                            data-testid="nav-payments"
                        >
                            <SidebarItem icon={<CreditCard />}>
                                Payments
                            </SidebarItem>
                        </Link>
                    )}
                    {can("payout", "list") && (
                        <Link
                            to="/payouts"
                            className="block rounded-lg px-2 py-1.5 text-sm hover:bg-muted"
                            data-testid="nav-payouts"
                        >
                            <SidebarItem icon={<Landmark />}>
                                Payouts
                            </SidebarItem>
                        </Link>
                    )}
                    {can("tradingAccount", "list") && (
                        <Link
                            to="/trading-accounts"
                            className="block rounded-lg px-2 py-1.5 text-sm hover:bg-muted"
                            data-testid="nav-trading-accounts"
                        >
                            <SidebarItem icon={<Wallet />}>
                                Trading accounts
                            </SidebarItem>
                        </Link>
                    )}
                    {can("user", "list") && (
                        <Link
                            to="/users"
                            className="block rounded-lg px-2 py-1.5 text-sm hover:bg-muted"
                            data-testid="nav-users"
                        >
                            <SidebarItem icon={<Users />}>Users</SidebarItem>
                        </Link>
                    )}
                    <Link
                        to="/roles"
                        className="block rounded-lg px-2 py-1.5 text-sm hover:bg-muted"
                        data-testid="nav-roles"
                    >
                        <SidebarItem icon={<ShieldCheck />}>Roles</SidebarItem>
                    </Link>
                </nav>
            }
            crumbs={crumbs}
            onCrumb={(to) => void navigate({ to })}
        >
            <Outlet />
        </AppShell>
    );
}
