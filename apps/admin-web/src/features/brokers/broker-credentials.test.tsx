// @vitest-environment happy-dom
import type { BrokerView } from "@propfirmcore/contracts/firm";
import { ConfirmProvider } from "@propfirmcore/ui/components/confirm-dialog";
import { Toaster, toast } from "@propfirmcore/ui/components/sonner";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { enableBridge, setBridgeKey } from "@/features/firm/firm-api.ts";
import { useUi } from "@/hooks/use-ui.ts";
import { BrokerCredentials } from "./broker-credentials.tsx";

vi.mock("@/features/firm/firm-api.ts", () => ({
    rotateIngestKey: vi.fn(),
    revokeIngestKey: vi.fn(),
    setBridgeKey: vi.fn(),
    enableBridge: vi.fn(),
}));

afterEach(() => {
    // Sonner keeps toasts in a module store that outlives the render.
    toast.dismiss();
    cleanup();
    vi.mocked(setBridgeKey).mockReset();
    useUi.getState().setError(null);
});

const broker: BrokerView = {
    id: "w",
    name: "Webhook",
    bridge: { provider: "webhook", url: "https://bridge.example/hook" },
    hasIngestKey: true,
    hasBridgeKey: true,
    bridgeDisabledAt: null,
};

function renderCredentials(view: BrokerView = broker) {
    render(
        <QueryClientProvider client={new QueryClient()}>
            <ConfirmProvider>
                <BrokerCredentials broker={view} />
            </ConfirmProvider>
            <Toaster />
        </QueryClientProvider>,
    );
}

describe("BrokerCredentials bridge key", () => {
    it("toasts once the key is saved", async () => {
        vi.mocked(setBridgeKey).mockResolvedValue(undefined);
        renderCredentials();

        await userEvent.type(screen.getByTestId("broker-bridge-key"), "s3cret");
        await userEvent.click(screen.getByTestId("broker-bridge-key-save"));

        expect(await screen.findByText("Bridge key saved")).toBeTruthy();
        expect(setBridgeKey).toHaveBeenCalledWith("w", "s3cret");
    });

    it("toasts once the key is cleared", async () => {
        vi.mocked(setBridgeKey).mockResolvedValue(undefined);
        renderCredentials();

        await userEvent.click(screen.getByTestId("broker-bridge-key-clear"));

        expect(await screen.findByText("Bridge key cleared")).toBeTruthy();
        expect(setBridgeKey).toHaveBeenCalledWith("w", null);
    });

    it("reports a failed save inline, without a success toast", async () => {
        vi.mocked(setBridgeKey).mockRejectedValue(new Error("nope"));
        renderCredentials();

        await userEvent.click(screen.getByTestId("broker-bridge-key-clear"));

        await vi.waitFor(() => expect(useUi.getState().error).not.toBeNull());
        expect(screen.queryByText("Bridge key cleared")).toBeNull();
    });
});

describe("BrokerCredentials disabled bridge", () => {
    it("says nothing while the bridge works", () => {
        renderCredentials();
        expect(screen.queryByTestId("broker-bridge-disabled")).toBeNull();
    });

    it("warns and re-enables a disabled bridge", async () => {
        vi.mocked(enableBridge).mockResolvedValue(undefined);
        renderCredentials({
            ...broker,
            bridgeDisabledAt: "2026-06-01T00:00:00.000Z",
        });

        expect(screen.getByTestId("broker-bridge-disabled")).toBeTruthy();
        await userEvent.click(screen.getByTestId("broker-bridge-enable"));

        expect(await screen.findByText("Bridge re-enabled")).toBeTruthy();
        expect(enableBridge).toHaveBeenCalledWith("w");
    });
});
