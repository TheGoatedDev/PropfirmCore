// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PayoutRailKeys } from "./payout-rail-keys.tsx";

vi.mock("@propfirmcore/api-client", async (original) => ({
    ...(await original<object>()),
    listPayoutRailCredentials: vi.fn().mockResolvedValue({ data: [] }),
    replacePayoutRailCredentials: vi.fn(),
}));

afterEach(cleanup);

describe("PayoutRailKeys", () => {
    it("gives every key field its own id, so each label names its own field", async () => {
        render(
            <QueryClientProvider client={new QueryClient()}>
                <PayoutRailKeys />
            </QueryClientProvider>
        );
        await screen.findByTestId("rail-keys-usdc");
        const ids = [...document.querySelectorAll("input, textarea")].map(
            (e) => e.id
        );
        expect(ids.length).toBeGreaterThan(0);
        expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
    });
});
