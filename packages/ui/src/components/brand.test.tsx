// @vitest-environment happy-dom
import type { BrandView } from "@propfirmcore/contracts/brand";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SidebarCollapsedContext } from "./app-shell";
import {
    BrandLogo,
    BrandProvider,
    brandStorageKey,
    brandStyleId,
    documentTitle,
    GuestBrand,
    useBrand,
} from "./brand";
import { ThemeProvider, useTheme } from "./theme-provider";

const acme: BrandView = {
    name: "Acme",
    logoUrl: "https://cdn.example.com/logo.svg",
    logoDarkUrl: null,
    faviconUrl: "/favicon.ico",
    supportEmail: null,
    defaultMode: "system",
    theme: { light: {}, dark: {}, radius: null },
};

beforeEach(() => localStorage.clear());
afterEach(() => {
    cleanup();
    document.head.innerHTML = "";
});

function Name() {
    return <span data-testid="name">{useBrand()?.name ?? "none"}</span>;
}

describe("BrandProvider", () => {
    it("loads, caches, and sets the favicon", async () => {
        render(
            <BrandProvider load={() => Promise.resolve(acme)}>
                <Name />
            </BrandProvider>,
        );
        await waitFor(() =>
            expect(screen.getByTestId("name").textContent).toBe("Acme"),
        );
        expect(JSON.parse(localStorage.getItem(brandStorageKey) ?? "")).toEqual(
            acme,
        );
        expect(
            document
                .querySelector<HTMLLinkElement>('link[rel="icon"]')
                ?.getAttribute("href"),
        ).toBe("/favicon.ico");
    });

    it("starts from the cached copy while loading", () => {
        localStorage.setItem(brandStorageKey, JSON.stringify(acme));
        render(
            <BrandProvider load={() => new Promise(() => {})}>
                <Name />
            </BrandProvider>,
        );
        expect(screen.getByTestId("name").textContent).toBe("Acme");
    });

    it("keeps working when the load fails", async () => {
        render(
            <BrandProvider load={() => Promise.reject(new Error("down"))}>
                <Name />
            </BrandProvider>,
        );
        await Promise.resolve();
        expect(screen.getByTestId("name").textContent).toBe("none");
    });
});

describe("BrandLogo", () => {
    const withBrand = (b: BrandView) =>
        render(
            <BrandProvider load={() => Promise.resolve(b)}>
                <BrandLogo />
            </BrandProvider>,
        );

    it("falls back to the neutral mark without a logo", async () => {
        withBrand({ ...acme, logoUrl: null });
        await waitFor(() =>
            expect(screen.getByTestId("brand-mark")).toBeTruthy(),
        );
    });

    it("shows the logo with the firm name as alt", async () => {
        withBrand(acme);
        const img = await screen.findByTestId("brand-logo");
        expect(img.getAttribute("alt")).toBe("Acme");
        expect(screen.queryByTestId("brand-logo-dark")).toBeNull();
    });

    it("adds the dark logo, hidden until dark mode", async () => {
        withBrand({ ...acme, logoDarkUrl: "/logo-dark.svg" });
        const light = await screen.findByTestId("brand-logo");
        const dark = screen.getByTestId("brand-logo-dark");
        expect(light.className).toContain("dark:hidden");
        expect(dark.className).toContain("hidden dark:block");
    });

    const collapsed = (b: BrandView) =>
        render(
            <BrandProvider load={() => Promise.resolve(b)}>
                <SidebarCollapsedContext.Provider value>
                    <BrandLogo />
                </SidebarCollapsedContext.Provider>
            </BrandProvider>,
        );

    it("shows the favicon instead of a wide logo in the collapsed rail", async () => {
        collapsed(acme);
        const icon = await screen.findByTestId("brand-icon");
        expect(icon.getAttribute("src")).toBe("/favicon.ico");
        expect(icon.getAttribute("alt")).toBe("Acme");
        expect(screen.queryByTestId("brand-logo")).toBeNull();
    });

    it("falls back to the neutral mark in the collapsed rail without a favicon", async () => {
        collapsed({ ...acme, faviconUrl: null });
        await waitFor(() =>
            expect(screen.getByTestId("brand-mark")).toBeTruthy(),
        );
        expect(screen.queryByTestId("brand-logo")).toBeNull();
    });
});

describe("theme", () => {
    it("writes the Firm tokens into one style tag", async () => {
        render(
            <BrandProvider
                load={() =>
                    Promise.resolve({
                        ...acme,
                        theme: {
                            light: { brand: "#e11d48" },
                            dark: { brand: "#ff8fa3" },
                            radius: null,
                        },
                    })
                }
            >
                <Name />
            </BrandProvider>,
        );
        await waitFor(() =>
            expect(document.getElementById(brandStyleId)?.textContent).toBe(
                ":root:not(.dark){--brand:#e11d48;}:root.dark{--brand:#ff8fa3;}",
            ),
        );
    });

    function Mode() {
        return <span data-testid="mode">{useTheme().theme}</span>;
    }
    const dark = () =>
        render(
            <BrandProvider
                load={() => Promise.resolve({ ...acme, defaultMode: "dark" })}
            >
                <ThemeProvider>
                    <Mode />
                </ThemeProvider>
            </BrandProvider>,
        );

    it("follows the Firm default mode until the user picks", async () => {
        dark();
        await waitFor(() =>
            expect(screen.getByTestId("mode").textContent).toBe("dark"),
        );
        expect(document.documentElement.classList.contains("dark")).toBe(true);
    });

    it("keeps the user's own pick over the Firm default", async () => {
        localStorage.setItem("vite-ui-theme", "light");
        dark();
        await screen.findByTestId("mode");
        await new Promise((r) => setTimeout(r, 0));
        expect(screen.getByTestId("mode").textContent).toBe("light");
    });
});

describe("documentTitle", () => {
    it("joins page and suffix", () => {
        expect(documentTitle("Payouts", "Acme Admin")).toBe(
            "Payouts · Acme Admin",
        );
    });

    it("uses the suffix alone without a page", () => {
        expect(documentTitle(undefined, "Acme")).toBe("Acme");
    });
});

describe("GuestBrand", () => {
    it("shows the name, sets the title, links support email", async () => {
        render(
            <BrandProvider
                load={() =>
                    Promise.resolve({
                        ...acme,
                        logoUrl: null,
                        supportEmail: "help@acme.test",
                    })
                }
            >
                <GuestBrand suffix="Admin">
                    <p>form</p>
                </GuestBrand>
            </BrandProvider>,
        );
        await screen.findByText("Acme Admin");
        expect(document.title).toBe("Acme Admin");
        expect(
            screen
                .getByRole("link", { name: "help@acme.test" })
                .getAttribute("href"),
        ).toBe("mailto:help@acme.test");
    });
});
