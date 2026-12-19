import { Alert, AlertDescription } from "@propfirmcore/ui/components/alert";
import { GuestBrand } from "@propfirmcore/ui/components/brand";
import { Outlet } from "@tanstack/react-router";
import { useUi } from "@/hooks/use-ui.ts";

export function GuestLayout() {
    const error = useUi((s) => s.error);
    return (
        <div className="min-h-svh space-y-6 p-6">
            {error ? (
                <Alert>
                    <AlertDescription>{error}</AlertDescription>
                </Alert>
            ) : null}
            <GuestBrand>
                <Outlet />
            </GuestBrand>
        </div>
    );
}
