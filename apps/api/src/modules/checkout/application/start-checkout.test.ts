import type { Db } from "@propfirmcore/db";
import { describe, expect, it } from "vitest";
import type { BridgeOf } from "@/modules/brokers/index.ts";
import { defaultFirmPath, loadFirmFromPath } from "@/modules/firm/index.ts";
import {
    returnUrl,
    stripeSettings,
} from "../infrastructure/stripe-checkout.ts";
import { startCheckout } from "./start-checkout.ts";

const base = loadFirmFromPath(defaultFirmPath());
const firm = {
    ...base,
    brands: [
        ...base.brands,
        {
            id: "beta",
            name: "Beta",
            hosts: ["beta.test"],
            listed: false,
            defaultMode: "system" as const,
        },
    ],
    products: base.products.map((p, i) =>
        i === 0 ? { ...p, brandId: "beta" } : p
    ),
};
const [product] = firm.products;

describe("startCheckout", () => {
    it("treats another Brand's Product as unknown, before touching the database", async () => {
        const r = await startCheckout({} as Db, firm, {} as BridgeOf, {
            userId: "u1",
            productId: product.id,
            brokerId: product.brokers[0],
            brandId: "main",
            returnHost: null,
        });
        expect(r._unsafeUnwrapErr()).toBe("unknown_product");
    });
});

describe("returnUrl", () => {
    it("keeps the trader URL's scheme and swaps in the Brand host", () => {
        stripeSettings.returnUrl = "https://propfirm.example.com";
        expect(returnUrl("pay_1", "beta.test")).toBe(
            "https://beta.test/checkout/return?payment=pay_1"
        );
        expect(returnUrl("pay_1", null)).toBe(
            "https://propfirm.example.com/checkout/return?payment=pay_1"
        );
    });
});
