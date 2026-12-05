import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { type BrokerSecrets, bridgeKeyOf, hashKey } from "./credentials.ts";

describe("hashKey", () => {
    it("matches the Better Auth apiKey plugin: SHA-256, base64url, no padding", () => {
        const hex = createHash("sha256").update("dev").digest("hex");
        expect(hashKey("dev")).toBe(
            Buffer.from(hex, "hex").toString("base64url"),
        );
        expect(hashKey("dev")).toMatch(/^[\w-]{43}$/);
    });
});

describe("bridgeKeyOf", () => {
    const secrets: BrokerSecrets = new Map([
        ["loopback", { hasIngestKey: true, bridgeKey: null }],
        ["mock", { hasIngestKey: true, bridgeKey: "b" }],
    ]);

    it("returns the Bridge key, if set", () => {
        expect(bridgeKeyOf(secrets, "mock")).toBe("b");
        expect(bridgeKeyOf(secrets, "loopback")).toBeUndefined();
        expect(bridgeKeyOf(secrets, "missing")).toBeUndefined();
    });
});
