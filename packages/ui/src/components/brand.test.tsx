// @vitest-environment happy-dom
import type { BrandView } from "@propfirmcore/contracts/brand";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    BrandLogo,
    BrandProvider,
    brandHead,
    brandStyleId,
    documentTitle,
    GuestBrand,
    modeScript,
    useBrand,
} from "./brand";
import { SidebarCollapsedContext } from "./sidebar-context";
import { ThemeProvider, useTheme } from "./theme-provider";

const acme: BrandView = {
    name: "Acme",
    firmName: null,
    siblings: [],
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

const resolveWith = (b: BrandView) => () => Promise.resolve(b);
const failLoad = () => Promise.reject(new Error("down"));

function Mode() {
    return <span data-testid="mode">{useTheme().theme}</span>;
}

function Name() {
    return <span data-testid="name">{useBrand()?.name ?? "none"}</span>;
}

describe("BrandProvider", () => {
    it("starts from the server's brand without loading it again", () => {
        const load = vi.fn(resolveWith(acme));
        render(
            <BrandProvider initial={acme} load={load}>
                <Name />
            </BrandProvider>
        );
        expect(screen.getByTestId("name").textContent).toBe("Acme");
        expect(load).not.toHaveBeenCalled();
    });

    it("loads in the browser when the server sent no brand, and sets the favicon", async () => {
        render(
            <BrandProvider initial={null} load={resolveWith(acme)}>
                <Name />
            </BrandProvider>
        );
        await waitFor(() =>
            expect(screen.getByTestId("name").textContent).toBe("Acme")
        );
        expect(
            document
                .querySelector<HTMLLinkElement>('link[rel="icon"]')
                ?.getAttribute("href")
        ).toBe("/favicon.ico");
    });

    it("keeps no brand in localStorage", async () => {
        render(
            <BrandProvider initial={null} load={resolveWith(acme)}>
                <Name />
            </BrandProvider>
        );
        await screen.findByText("Acme");
        expect(localStorage.length).toBe(0);
    });

    it("keeps working when the load fails", async () => {
        render(
            <BrandProvider initial={null} load={failLoad}>
                <Name />
            </BrandProvider>
        );
        await Promise.resolve();
        expect(screen.getByTestId("name").textContent).toBe("none");
    });
});

describe("modeScript", () => {
    let osDark = false;
    beforeEach(() => {
        osDark = false;
        document.documentElement.className = "";
        vi.stubGlobal("matchMedia", () => ({ matches: osDark }));
    });
    afterEach(() => vi.unstubAllGlobals());

    const run = (firmDefault: "light" | "dark" | "system") => {
        new Function(modeScript(firmDefault))();
        return document.documentElement.classList.contains("dark");
    };

    it("uses the user's pick first", () => {
        localStorage.setItem("vite-ui-theme", "light");
        expect(run("dark")).toBe(false);
    });

    it("falls back to the firm default mode", () => {
        expect(run("dark")).toBe(true);
        document.documentElement.className = "";
        osDark = true;
        expect(run("light")).toBe(false);
    });

    it("follows the OS when the firm default is system", () => {
        osDark = true;
        expect(run("system")).toBe(true);
    });
});

describe("BrandLogo", () => {
    const withBrand = (b: BrandView) =>
        render(
            <BrandProvider initial={null} load={resolveWith(b)}>
                <BrandLogo />
            </BrandProvider>
        );

    it("falls back to the neutral mark without a logo", async () => {
        withBrand({ ...acme, logoUrl: null });
        await waitFor(() =>
            expect(screen.getByTestId("brand-mark")).toBeTruthy()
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
            <BrandProvider initial={null} load={resolveWith(b)}>
                <SidebarCollapsedContext.Provider value>
                    <BrandLogo />
                </SidebarCollapsedContext.Provider>
            </BrandProvider>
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
            expect(screen.getByTestId("brand-mark")).toBeTruthy()
        );
        expect(screen.queryByTestId("brand-logo")).toBeNull();
    });

    it("names the neutral mark in the collapsed rail, where the name text is hidden", async () => {
        collapsed({ ...acme, logoUrl: null, faviconUrl: null });
        expect(await screen.findByRole("img", { name: "Acme" })).toBeTruthy();
    });
});

describe("theme", () => {
    it("writes the Firm tokens into one style tag", async () => {
        render(
            <BrandProvider
                initial={null}
                load={resolveWith({
                    ...acme,
                    theme: {
                        light: { brand: "#e11d48" },
                        dark: { brand: "#ff8fa3" },
                        radius: null,
                    },
                })}
            >
                <Name />
            </BrandProvider>
        );
        await waitFor(() =>
            expect(
                document.querySelector(`#${brandStyleId}`)?.textContent
            ).toBe(
                ":root:not(.dark){--brand:#e11d48;}:root.dark{--brand:#ff8fa3;}"
            )
        );
    });

    const dark = () =>
        render(
            <BrandProvider
                initial={null}
                load={resolveWith({ ...acme, defaultMode: "dark" })}
            >
                <ThemeProvider>
                    <Mode />
                </ThemeProvider>
            </BrandProvider>
        );

    it("follows the Firm default mode until the user picks", async () => {
        dark();
        await waitFor(() =>
            expect(screen.getByTestId("mode").textContent).toBe("dark")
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
            "Payouts · Acme Admin"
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
                initial={null}
                load={resolveWith({
                    ...acme,
                    logoUrl: null,
                    supportEmail: "help@acme.test",
                })}
            >
                <GuestBrand suffix="Admin">
                    <p>form</p>
                </GuestBrand>
            </BrandProvider>
        );
        await screen.findByText("Acme Admin");
        expect(document.title).toBe("Acme Admin");
        expect(
            screen
                .getByRole("link", { name: "help@acme.test" })
                .getAttribute("href")
        ).toBe("mailto:help@acme.test");
    });
});

describe("brandHead", () => {
    it("puts the title, favicon and tokens into the server head", () => {
        const head = brandHead(
            {
                ...acme,
                theme: { light: { brand: "#e11d48" }, dark: {}, radius: null },
            },
            "Admin",
            "Admin"
        );
        expect(head.meta).toEqual([{ title: "Acme Admin" }]);
        expect(head.links).toEqual([{ rel: "icon", href: "/favicon.ico" }]);
        expect(head.styles).toEqual([
            {
                id: brandStyleId,
                children: ":root:not(.dark){--brand:#e11d48;}:root.dark{}",
            },
        ]);
    });

    it("falls back to the app name without a brand", () => {
        expect(brandHead(null, "Trader")).toEqual({
            meta: [{ title: "Trader" }],
            links: [],
            styles: [],
        });
    });
});

describe("Brand of a Firm", () => {
    const alpha: BrandView = {
        ...acme,
        name: "Alpha",
        logoUrl: null,
        firmName: "Acme",
        siblings: [{ name: "Beta", url: "https://beta.test" }],
    };

    it("shows the byline, the footer and the listed siblings", () => {
        render(
            <BrandProvider initial={alpha} load={resolveWith(alpha)}>
                <GuestBrand>
                    <p>form</p>
                </GuestBrand>
            </BrandProvider>
        );
        expect(screen.getByTestId("brand-byline").textContent).toBe("by Acme");
        expect(screen.getByTestId("brand-footer").textContent).toContain(
            "Alpha is a brand of Acme."
        );
        expect(
            screen.getByRole("link", { name: "Beta" }).getAttribute("href")
        ).toBe("https://beta.test");
    });

    it("leaves the footer out when asked, as admin sign-in does", () => {
        render(
            <BrandProvider initial={alpha} load={resolveWith(alpha)}>
                <GuestBrand footer={false}>
                    <p>form</p>
                </GuestBrand>
            </BrandProvider>
        );
        expect(screen.getByTestId("brand-byline").textContent).toBe("by Acme");
        expect(screen.queryByTestId("brand-footer")).toBeNull();
    });

    it("shows neither when the Brand is the Firm and nothing is listed", () => {
        render(
            <BrandProvider initial={acme} load={resolveWith(acme)}>
                <GuestBrand>
                    <p>form</p>
                </GuestBrand>
            </BrandProvider>
        );
        expect(screen.queryByTestId("brand-byline")).toBeNull();
        expect(screen.queryByTestId("brand-footer")).toBeNull();
    });
});
