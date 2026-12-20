import type { BrandView } from "@propfirmcore/contracts/brand";
import { themeCss } from "@propfirmcore/contracts/brand";
import { cn } from "@propfirmcore/ui/lib/utils";
import { Building2 } from "lucide-react";
import type { ReactNode } from "react";
import { createContext, useContext, useEffect, useState } from "react";
import { SidebarCollapsedContext } from "./sidebar-context";

const BrandContext = createContext<BrandView | null>(null);
const SetBrandContext = createContext<(brand: BrandView) => void>(
    () => undefined
);

function setFavicon(href: string | null) {
    let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!href) {
        link?.remove();
        return;
    }
    if (!link) {
        link = document.createElement("link");
        link.rel = "icon";
        document.head.append(link);
    }
    link.href = href;
}

export const brandStyleId = "firm-brand";

/** Writes the Firm's tokens into one style tag over the shipped theme. */
export function applyTheme(theme: BrandView["theme"]) {
    let style = document.querySelector(`#${brandStyleId}`);
    if (!style) {
        style = document.createElement("style");
        style.id = brandStyleId;
        document.head.append(style);
    }
    style.textContent = themeCss(theme);
}

/**
 * The Firm brand. Starts from what the server rendered into the page; loads
 * it in the browser only when the server sent none.
 */
export function BrandProvider({
    initial,
    load,
    children,
}: {
    initial: BrandView | null;
    load: () => Promise<BrandView>;
    children: ReactNode;
}) {
    const [brand, setBrand] = useState<BrandView | null>(initial);
    const [needsLoad] = useState(!initial);

    useEffect(() => {
        if (!needsLoad) {
            return;
        }
        let live = true;
        load().then(
            (next) => {
                if (live) {
                    setBrand(next);
                }
            },
            () => {
                // Keep the neutral brand; the app still works.
            }
        );
        return () => {
            live = false;
        };
    }, [load, needsLoad]);

    useEffect(() => {
        if (!brand) {
            return;
        }
        setFavicon(brand.faviconUrl);
        applyTheme(brand.theme);
    }, [brand]);

    return (
        <SetBrandContext.Provider value={setBrand}>
            <BrandContext.Provider value={brand}>
                {children}
            </BrandContext.Provider>
        </SetBrandContext.Provider>
    );
}

export function useBrand(): BrandView | null {
    return useContext(BrandContext);
}

/** Apply a brand now, such as after an Admin saves it. */
export function useSetBrand(): (brand: BrandView) => void {
    return useContext(SetBrandContext);
}

/**
 * Route `head()` for the HTML shell: title, favicon and the Firm tokens, so
 * the first paint is already branded. `fallback` names the app without one.
 */
export function brandHead(
    brand: BrandView | null,
    fallback: string,
    suffix?: string
) {
    return {
        meta: [
            {
                title: brand
                    ? [brand.name, suffix].filter(Boolean).join(" ")
                    : fallback,
            },
        ],
        links: brand?.faviconUrl
            ? [{ rel: "icon", href: brand.faviconUrl }]
            : [],
        styles: brand
            ? [{ id: brandStyleId, children: themeCss(brand.theme) }]
            : [],
    };
}

/** `<page> · <suffix>`, or the suffix alone. */
export function documentTitle(page: string | undefined, suffix: string) {
    return page ? `${page} · ${suffix}` : suffix;
}

export function useDocumentTitle(page: string | undefined, suffix: string) {
    useEffect(() => {
        if (suffix) {
            document.title = documentTitle(page, suffix);
        }
    }, [page, suffix]);
}

/** The Firm logo, with its dark variant under `.dark`; else a neutral mark. */
export function BrandLogo({ className }: { className?: string }) {
    const brand = useBrand();
    const rail = useContext(SidebarCollapsedContext);
    // A wordmark is unreadable in the icon rail; the favicon is the square mark.
    if (rail && brand?.logoUrl && brand.faviconUrl) {
        return (
            <img
                alt={brand.name}
                className={cn("size-8 shrink-0 object-contain", className)}
                data-testid="brand-icon"
                height={32}
                src={brand.faviconUrl}
                width={32}
            />
        );
    }
    if (!brand?.logoUrl || rail) {
        return (
            <span
                className={cn(
                    "bg-brand text-brand-foreground flex size-8 shrink-0 items-center justify-center rounded-lg",
                    className
                )}
                data-testid="brand-mark"
                // The rail hides the name text, so the mark carries it.
                {...(rail ? { role: "img", "aria-label": brand?.name } : {})}
            >
                <Building2 aria-hidden className="size-5" />
            </span>
        );
    }
    const dark = brand.logoDarkUrl;
    // Shrinks to fit beside a label such as "Admin"; never wider than 10rem.
    const img = "h-8 w-auto max-w-full min-w-0 object-contain object-left";
    return (
        <span className={cn("flex max-w-40 min-w-0 items-center", className)}>
            {/* biome-ignore lint/correctness/useImageSize: the Firm's logo has an unknown aspect ratio; CSS fixes the height and lets width follow */}
            <img
                alt={brand.name}
                className={cn(img, dark && "dark:hidden")}
                data-testid="brand-logo"
                src={brand.logoUrl}
            />
            {dark ? (
                // biome-ignore lint/correctness/useImageSize: the Firm's logo has an unknown aspect ratio; CSS fixes the height and lets width follow
                <img
                    alt={brand.name}
                    className={cn(img, "hidden dark:block")}
                    data-testid="brand-logo-dark"
                    src={dark}
                />
            ) : null}
        </span>
    );
}

/** "by <Firm>" beside the Brand's name; nothing when the names match. */
export function BrandByline({ className }: { className?: string }) {
    const brand = useBrand();
    const rail = useContext(SidebarCollapsedContext);
    if (!brand?.firmName || rail) {
        return null;
    }
    return (
        <span
            className={cn(
                "text-muted-foreground truncate text-xs font-normal",
                className
            )}
            data-testid="brand-byline"
        >
            by {brand.firmName}
        </span>
    );
}

/** "<Brand> is a brand of <Firm>", and links to the Firm's other listed Brands. */
export function BrandFooter({ className }: { className?: string }) {
    const brand = useBrand();
    if (!(brand?.firmName || brand?.siblings.length)) {
        return null;
    }
    const firm = brand.firmName ?? brand.name;
    return (
        <footer
            className={cn("text-muted-foreground space-y-1 text-xs", className)}
            data-testid="brand-footer"
        >
            {brand.firmName ? (
                <p>
                    {brand.name} is a brand of {brand.firmName}.
                </p>
            ) : null}
            {brand.siblings.length ? (
                <nav aria-label={`Also from ${firm}`}>
                    Also from {firm}:{" "}
                    {brand.siblings.map((b, i) => (
                        <span key={b.url}>
                            {i ? " · " : null}
                            <a
                                className="underline underline-offset-4"
                                href={b.url}
                            >
                                {b.name}
                            </a>
                        </span>
                    ))}
                </nav>
            ) : null}
        </footer>
    );
}

/** Logo and name above signed-out pages; support email below them. */
export function GuestBrand({
    suffix,
    footer = true,
    children,
}: {
    suffix?: string;
    /** The "brand of" line and sibling links; admin leaves them out. */
    footer?: boolean;
    children: ReactNode;
}) {
    const brand = useBrand();
    const name = brand ? [brand.name, suffix].filter(Boolean).join(" ") : "";
    useDocumentTitle(undefined, name);
    const label = brand?.logoUrl ? (suffix ?? brand.name) : name;
    return (
        <div className="space-y-6">
            <div className="flex items-center gap-2 text-lg font-semibold">
                <BrandLogo />
                {/* A logo already says the name; the suffix still shows. */}
                <span
                    className={
                        brand?.logoUrl && !suffix ? "sr-only" : undefined
                    }
                >
                    {label}
                </span>
                <BrandByline className="hidden self-end pb-1 sm:inline" />
            </div>
            {children}
            {brand?.supportEmail ? (
                <p
                    className="text-muted-foreground text-sm"
                    data-testid="support-email"
                >
                    Help:{" "}
                    <a
                        className="underline underline-offset-4"
                        href={`mailto:${brand.supportEmail}`}
                    >
                        {brand.supportEmail}
                    </a>
                </p>
            ) : null}
            {footer ? <BrandFooter /> : null}
        </div>
    );
}

/**
 * Inline script for <head>: sets the mode class before first paint. The
 * user's pick wins, then the Firm default, then the OS.
 */
export function modeScript(firmDefault: BrandView["defaultMode"]): string {
    return `(() => {
    var t = null;
    try { t = localStorage.getItem("vite-ui-theme"); } catch (e) {}
    t = t || ${JSON.stringify(firmDefault)};
    if (t === "dark" || (t === "system" && matchMedia("(prefers-color-scheme: dark)").matches))
        document.documentElement.classList.add("dark");
})();`;
}
