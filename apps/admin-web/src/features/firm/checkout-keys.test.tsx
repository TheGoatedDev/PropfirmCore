// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CheckoutKeys } from "./checkout-keys.tsx";

const api = vi.hoisted(() => ({
    list: vi.fn(),
    replace: vi.fn(),
}));
vi.mock("@propfirmcore/api-client", async (original) => ({
    ...(await original<object>()),
    listCheckoutCredentials: api.list,
    replaceCheckoutCredentials: api.replace,
}));

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

function renderKeys() {
    const qc = new QueryClient({
        defaultOptions: { queries: { retry: false } },
    });
    render(
        <QueryClientProvider client={qc}>
            <CheckoutKeys />
        </QueryClientProvider>
    );
}

async function paste(testId: string, text: string) {
    await userEvent.click(screen.getByTestId(testId));
    await userEvent.paste(text);
}

describe("CheckoutKeys", () => {
    it("saves both keys and then shows only the mode and last 4", async () => {
        api.list.mockResolvedValue([
            {
                provider: "stripe",
                set: false,
                mode: null,
                secretKeyLast4: null,
            },
        ]);
        api.replace.mockResolvedValue([
            {
                provider: "stripe",
                set: true,
                mode: "test",
                secretKeyLast4: "wxyz",
            },
        ]);
        renderKeys();
        expect(
            (await screen.findByTestId("stripe-keys-status")).textContent
        ).toContain("Not set");
        expect(screen.getAllByText("Not set")).toHaveLength(1);

        await paste("stripe-secret-key", "sk_test_51abcwxyz");
        await paste("stripe-webhook-secret", "whsec_abc");
        await userEvent.click(screen.getByTestId("stripe-keys-save"));

        expect(api.replace).toHaveBeenCalledWith({
            path: { provider: "stripe" },
            body: {
                secretKey: "sk_test_51abcwxyz",
                webhookSecret: "whsec_abc",
            },
        });
        expect(
            (await screen.findByText("Test key ending wxyz")).textContent
        ).toBeTruthy();
        expect(
            (screen.getByTestId("stripe-secret-key") as HTMLInputElement).value
        ).toBe("");
    });

    it("refuses a publishable key", async () => {
        api.list.mockResolvedValue([]);
        renderKeys();
        await paste("stripe-secret-key", "pk_test_123");
        await paste("stripe-webhook-secret", "whsec_abc");
        await userEvent.click(screen.getByTestId("stripe-keys-save"));

        expect(await screen.findByText("Starts with sk_ or rk_.")).toBeTruthy();
        expect(api.replace).not.toHaveBeenCalled();
    });
});
