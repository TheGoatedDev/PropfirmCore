import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type { TradingAccount } from "@propfirmcore/contracts/trading-accounts";
import { Webhook } from "standardwebhooks";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getBridge } from "@/modules/brokers/application/bridges.ts";

const firm = {
    brokers: [
        {
            id: "w",
            name: "W",
            bridge: { provider: "webhook", url: "https://bridge.example/hook" },
        },
    ],
    checkout: { provider: "manual", currency: "USD" },
} as FirmConfig;

const account = { id: "a1" } as TradingAccount;

describe("getBridge", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("webhook signs with the Broker's Bridge key", async () => {
        const fetchMock = vi
            .fn()
            .mockResolvedValue(new Response(null, { status: 204 }));
        vi.stubGlobal("fetch", fetchMock);
        const bridge = getBridge(
            firm,
            "w",
            new Map([["w", { hasIngestKey: false, bridgeKey: "bk" }]]),
        );
        await bridge?.freeze(account);
        const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
        const headers = init.headers as Record<string, string>;
        expect(
            new Webhook("bk", { format: "raw" }).verify(
                init.body as string,
                headers,
            ),
        ).toMatchObject({ type: "account.frozen" });
        // The key signs; it never travels.
        expect(headers).not.toHaveProperty("Authorization");
    });

    it("webhook without a Bridge key sends no signature", async () => {
        const fetchMock = vi
            .fn()
            .mockResolvedValue(new Response(null, { status: 204 }));
        vi.stubGlobal("fetch", fetchMock);
        await getBridge(firm, "w", new Map())?.freeze(account);
        const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
        expect(init.headers).not.toHaveProperty("webhook-signature");
    });

    it("a disabled webhook bridge delivers nothing", async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        const bridge = getBridge(
            firm,
            "w",
            new Map([
                [
                    "w",
                    {
                        hasIngestKey: false,
                        bridgeKey: "bk",
                        bridgeDisabledAt: new Date(),
                    },
                ],
            ]),
        );
        await expect(bridge?.freeze(account)).rejects.toThrow(
            "bridge disabled",
        );
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
