// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it as test, vi } from "vitest";
import { ThemeProvider } from "./theme-provider";

let dark = false;
const listeners = new Set<() => void>();

beforeEach(() => {
    dark = false;
    listeners.clear();
    localStorage.clear();
    vi.stubGlobal("matchMedia", (query: string) => ({
        get matches() {
            return dark;
        },
        media: query,
        addEventListener: (_: string, fn: () => void) => listeners.add(fn),
        removeEventListener: (_: string, fn: () => void) =>
            listeners.delete(fn),
    }));
});

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

function osTurns(next: boolean) {
    dark = next;
    act(() => {
        for (const fn of listeners) {
            fn();
        }
    });
}

const isDark = () => document.documentElement.classList.contains("dark");

test("follows the OS switch live while the mode is system", () => {
    render(<ThemeProvider>x</ThemeProvider>);
    expect(isDark()).toBe(false);
    osTurns(true);
    expect(isDark()).toBe(true);
    osTurns(false);
    expect(isDark()).toBe(false);
});

test("ignores the OS switch once the user picked a mode", () => {
    localStorage.setItem("vite-ui-theme", "light");
    render(<ThemeProvider>x</ThemeProvider>);
    osTurns(true);
    expect(isDark()).toBe(false);
});
