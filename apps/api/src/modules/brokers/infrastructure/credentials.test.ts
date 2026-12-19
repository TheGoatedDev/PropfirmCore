import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { BrokerSecrets } from "@/modules/brokers/infrastructure/credentials.ts";
import {
    bridgeKeysOf,
    hashKey,
} from "@/modules/brokers/infrastructure/credentials.ts";

const sha256Base64Url = /^[\w-]{43}$/u;

describe("hashKey", () => {
    it("matches the Better Auth apiKey plugin: SHA-256, base64url, no padding", () => {
        const hex = createHash("sha256").update("dev").digest("hex");
        expect(hashKey("dev")).toBe(
            Buffer.from(hex, "hex").toString("base64url")
        );
        expect(hashKey("dev")).toMatch(sha256Base64Url);
    });
});

describe("bridgeKeysOf", () => {
    const now = new Date("2026-06-01T00:00:00Z");
    const later = new Date("2026-06-01T12:00:00Z");
    const earlier = new Date("2026-05-31T12:00:00Z");
    const secrets: BrokerSecrets = new Map([
        ["loopback", { hasIngestKey: true, bridgeKey: null }],
        ["mock", { hasIngestKey: true, bridgeKey: "b" }],
        [
            "rolling",
            {
                hasIngestKey: true,
                bridgeKey: "new",
                previousBridgeKey: "old",
                previousUntil: later,
            },
        ],
        [
            "rolled",
            {
                hasIngestKey: true,
                bridgeKey: "new",
                previousBridgeKey: "old",
                previousUntil: earlier,
            },
        ],
    ]);

    it("returns the Bridge key, if set", () => {
        expect(bridgeKeysOf(secrets, "mock", now)).toEqual(["b"]);
        expect(bridgeKeysOf(secrets, "loopback", now)).toEqual([]);
        expect(bridgeKeysOf(secrets, "missing", now)).toEqual([]);
    });

    it("adds the replaced key until its overlap ends", () => {
        expect(bridgeKeysOf(secrets, "rolling", now)).toEqual(["new", "old"]);
        expect(bridgeKeysOf(secrets, "rolled", now)).toEqual(["new"]);
    });
});
