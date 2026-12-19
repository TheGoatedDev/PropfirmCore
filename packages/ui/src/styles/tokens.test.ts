import { readFileSync } from "node:fs";
import { defaultTokens } from "@propfirmcore/contracts/brand";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./globals.css", import.meta.url), "utf8");

const TOKEN = /--(?<name>[a-z-]+):\s*(?<value>[^;]+);/gu;

function block(selector: string): Record<string, string> {
    const start = css.indexOf(`${selector} {`);
    const body = css.slice(start, css.indexOf("}", start));
    return Object.fromEntries(
        [...body.matchAll(TOKEN)].map((m) => [
            m.groups?.name,
            m.groups?.value?.trim(),
        ])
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
