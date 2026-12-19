// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KycKeys } from "./kyc-keys.tsx";

const api = vi.hoisted(() => ({
    list: vi.fn(),
    replace: vi.fn(),
}));
vi.mock("@propfirmcore/api-client", async (original) => ({
    ...(await original<object>()),
    listKycCredentials: api.list,
    replaceKycCredentials: api.replace,
}));

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

const unset = (provider: string) => ({
    provider,
    set: false,
    mode: null,
    keyLast4: null,
});

function renderKeys(initial?: "stripe" | "sumsub") {
    const qc = new QueryClient({
        defaultOptions: { queries: { retry: false } },
    });
    render(
        <QueryClientProvider client={qc}>
            <KycKeys initial={initial} />
        </QueryClientProvider>
    );
}

async function paste(testId: string, text: string) {
    await userEvent.click(screen.getByTestId(testId));
    await userEvent.paste(text);
}

describe("KycKeys", () => {
    it("saves Sumsub keys and then shows only the mode and last 4", async () => {
        api.list.mockResolvedValue([unset("sumsub")]);
        api.replace.mockResolvedValue([
            { provider: "sumsub", set: true, mode: "test", keyLast4: "wxyz" },
        ]);
        renderKeys("sumsub");
        expect(
            (await screen.findByTestId("kyc-keys-status")).textContent
        ).toContain("Not set");

        await paste("kyc-sumsub-appToken", "sbx:token-wxyz");
        await paste("kyc-sumsub-secretKey", "secret-123456");
        await paste("kyc-sumsub-webhookSecret", "hook-123456");
        await paste("kyc-sumsub-levelName", "basic-kyc-level");
        await userEvent.click(screen.getByTestId("kyc-keys-save"));

        expect(api.replace).toHaveBeenCalledWith({
            path: { provider: "sumsub" },
            body: {
                appToken: "sbx:token-wxyz",
                secretKey: "secret-123456",
                webhookSecret: "hook-123456",
                levelName: "basic-kyc-level",
            },
        });
        expect(await screen.findByText("Test key ending wxyz")).toBeTruthy();
        expect(
            (screen.getByTestId("kyc-sumsub-appToken") as HTMLInputElement)
                .value
        ).toBe("");
    });

    it("refuses a Stripe publishable key", async () => {
        api.list.mockResolvedValue([unset("stripe")]);
        renderKeys();
        await paste("kyc-stripe-secretKey", "pk_test_123");
        await paste("kyc-stripe-webhookSecret", "whsec_abc");
        await userEvent.click(screen.getByTestId("kyc-keys-save"));
        expect(await screen.findByTestId("kyc-keys-form-stripe")).toBeTruthy();
        expect(api.replace).not.toHaveBeenCalled();
    });
});
