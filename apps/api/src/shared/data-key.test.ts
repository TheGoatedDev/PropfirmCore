import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createDataKey, DataKeyError } from "./data-key.ts";

const key = () => createDataKey(randomBytes(32).toString("base64"));

describe("createDataKey", () => {
    it("round-trips and never repeats a ciphertext", () => {
        const k = key();
        const a = k.encrypt("DE89370400440532013000");
        expect(k.decrypt(a)).toBe("DE89370400440532013000");
        expect(k.encrypt("DE89370400440532013000")).not.toBe(a);
        expect(a).not.toContain("DE89");
    });

    it("refuses another key's box", () => {
        expect(() => key().decrypt(key().encrypt("x"))).toThrow(DataKeyError);
    });

    it("refuses a tampered box", () => {
        const k = key();
        const parts = k.encrypt("secret").split(".");
        parts[4] = Buffer.from("public").toString("base64url");
        expect(() => k.decrypt(parts.join("."))).toThrow();
    });

    it("refuses a key that is not 32 bytes", () => {
        expect(() => createDataKey(randomBytes(16).toString("base64"))).toThrow(
            DataKeyError
        );
    });
});
