import { Alert, AlertDescription } from "@propfirmcore/ui/components/alert";
import { GuestBrand } from "@propfirmcore/ui/components/brand";
import { getRouteApi, Outlet } from "@tanstack/react-router";
import { useUi } from "@/hooks/use-ui.ts";

const route = getRouteApi("/_guest");

export function GuestLayout() {
    const { me } = route.useRouteContext();
    const error = useUi((s) => s.error);
    if (me) {
        return (
            <p data-testid="guest-not-admin">
                This account has no admin access.
            </p>
        );
    }
    return (
        <div className="min-h-svh space-y-6 p-6">
            {error ? (
                <Alert>
                    <AlertDescription>{error}</AlertDescription>
                </Alert>
            ) : null}
            <GuestBrand suffix="Admin">
                <Outlet />
            </GuestBrand>
        </div>
    );
}
