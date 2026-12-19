import { errorMessage, startKycSession } from "@propfirmcore/api-client";
import { Button } from "@propfirmcore/ui/components/button";
import { useMutation } from "@tanstack/react-query";
import { useCallback } from "react";
import { useUi } from "@/hooks/use-ui.ts";

/** Opens the provider's hosted check. The url works once, so it is never kept. */
export function VerifyIdentityButton({
    retry = false,
    size,
}: {
    retry?: boolean;
    size?: "sm" | "default";
}) {
    const setError = useUi((s) => s.setError);
    const start = useMutation({
        mutationFn: () => startKycSession(),
        onSuccess: (data) => {
            if (data?.url) {
                window.location.assign(data.url);
            }
        },
        onError: (error) =>
            setError(errorMessage(error, "Could not start verification")),
    });
    const { mutate } = start;
    const onClick = useCallback(() => {
        setError(null);
        mutate();
    }, [setError, mutate]);
    return (
        <Button
            data-testid="kyc-verify"
            disabled={start.isPending || start.isSuccess}
            onClick={onClick}
            size={size}
            type="button"
        >
            {retry ? "Try again" : "Verify identity"}
        </Button>
    );
}
