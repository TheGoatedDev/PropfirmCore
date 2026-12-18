import { describe, expect, it } from "vitest";
import { createLogger } from "./logger.ts";

describe("createLogger", () => {
    it("keeps the given level", () => {
        expect(
            createLogger({ level: "warn", nodeEnv: "production" }).level,
        ).toBe("warn");
    });
});
