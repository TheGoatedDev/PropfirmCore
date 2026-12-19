// @vitest-environment happy-dom
import type { BrandView } from "@propfirmcore/contracts/brand";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
    BrandLogo,
    BrandProvider,
    brandStorageKey,
    documentTitle,
    GuestBrand,
    useBrand,
} from "./brand";

const acme: BrandView = {
    name: "Acme",
    logoUrl: "https://cdn.example.com/logo.svg",
    logoDarkUrl: null,
    faviconUrl: "/favicon.ico",
    supportEmail: null,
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
