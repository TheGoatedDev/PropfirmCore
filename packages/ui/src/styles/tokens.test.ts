import { readFileSync } from "node:fs";
import { defaultTokens } from "@propfirmcore/contracts/brand";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./globals.css", import.meta.url), "utf8");

function block(selector: string): Record<string, string> {
    const start = css.indexOf(`${selector} {`);
    const body = css.slice(start, css.indexOf("}", start));
    return Object.fromEntries(
        [...body.matchAll(/--([a-z-]+):\s*([^;]+);/g)].map((m) => [
            m[1],
            m[2]?.trim(),
        ]),
    );
}

// Contrast checks run on the TS copy; it must match what the apps ship.
describe("defaultTokens", () => {
    it.each([
        ["light", ":root"],
        ["dark", ".dark"],
    ] as const)("matches globals.css in %s mode", (mode, selector) => {
        const shipped = block(selector);
        for (const [token, value] of Object.entries(defaultTokens[mode])) {
            expect(shipped[token], token).toBe(value);
        }
    });
});
