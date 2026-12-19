import { type BrandView, themeCss } from "@propfirmcore/contracts/brand";
import { cn } from "@propfirmcore/ui/lib/utils";
import { Building2 } from "lucide-react";
import {
    createContext,
    type ReactNode,
    useCallback,
    useContext,
    useEffect,
    useState,
} from "react";
import { SidebarCollapsedContext } from "./app-shell";

export const brandStorageKey = "firm-brand";

const BrandContext = createContext<BrandView | null>(null);
const SetBrandContext = createContext<(brand: BrandView) => void>(() => {});

function cached(): BrandView | null {
    try {
        const raw = localStorage.getItem(brandStorageKey);
        return raw ? (JSON.parse(raw) as BrandView) : null;
    } catch {
        return null;
    }
}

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
    let style = document.getElementById(brandStyleId);
    if (!style) {
        style = document.createElement("style");
        style.id = brandStyleId;
        document.head.append(style);
    }
    style.textContent = themeCss(theme);
}

/**
 * Loads the Firm brand and applies the favicon. Starts from the last copy in
 * localStorage, so a returning visitor sees the brand at once.
 */
export function BrandProvider({
    load,
    children,
}: {
    load: () => Promise<BrandView>;
    children: ReactNode;
}) {
    const [brand, setBrandState] = useState<BrandView | null>(cached);
    const setBrand = useCallback((next: BrandView) => {
        setBrandState(next);
        try {
            localStorage.setItem(brandStorageKey, JSON.stringify(next));
        } catch {
            // Storage full or blocked: the brand still applies this visit.
        }
    }, []);

    useEffect(() => {
        let live = true;
        load().then(
            (next) => {
                if (live) setBrand(next);
            },
            () => {
                // Keep the cached or neutral brand; the app still works.
            },
        );
        return () => {
            live = false;
        };
    }, [load, setBrand]);

    useEffect(() => {
        if (!brand) return;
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

/** `<page> · <suffix>`, or the suffix alone. */
export function documentTitle(page: string | undefined, suffix: string) {
    return page ? `${page} · ${suffix}` : suffix;
}

export function useDocumentTitle(page: string | undefined, suffix: string) {
    useEffect(() => {
        if (suffix) document.title = documentTitle(page, suffix);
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
                src={brand.faviconUrl}
                alt={brand.name}
                className={cn("size-8 shrink-0 object-contain", className)}
                data-testid="brand-icon"
            />
        );
    }
    if (!brand?.logoUrl || rail) {
        return (
            <span
                className={cn(
                    "flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand text-brand-foreground",
                    className,
                )}
                data-testid="brand-mark"
            >
                <Building2 className="size-5" aria-hidden />
            </span>
        );
    }
    const dark = brand.logoDarkUrl;
    // Shrinks to fit beside a label such as "Admin"; never wider than 10rem.
    const img = "h-8 w-auto max-w-full min-w-0 object-contain object-left";
    return (
        <span className={cn("flex min-w-0 max-w-40 items-center", className)}>
            <img
                src={brand.logoUrl}
                alt={brand.name}
                className={cn(img, dark && "dark:hidden")}
                data-testid="brand-logo"
            />
            {dark ? (
                <img
                    src={dark}
                    alt={brand.name}
                    className={cn(img, "hidden dark:block")}
                    data-testid="brand-logo-dark"
                />
            ) : null}
        </span>
    );
}

/** Logo and name above signed-out pages; support email below them. */
export function GuestBrand({
    suffix,
    children,
}: {
    suffix?: string;
    children: ReactNode;
}) {
    const brand = useBrand();
    const name = brand ? [brand.name, suffix].filter(Boolean).join(" ") : "";
    useDocumentTitle(undefined, name);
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
                    {brand?.logoUrl ? (suffix ?? brand.name) : name}
                </span>
            </div>
            {children}
            {brand?.supportEmail ? (
                <p
                    className="text-sm text-muted-foreground"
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
        </div>
    );
}

/**
 * Inline script for <head>: applies the cached brand and the user's mode
 * before first paint, so a returning visitor sees no flash.
 */
export function brandScript(suffix?: string): string {
    const title = suffix
        ? `b.name + ${JSON.stringify(` ${suffix}`)}`
        : "b.name";
    return `(() => {
    var b = null;
    try { b = JSON.parse(localStorage.getItem(${JSON.stringify(brandStorageKey)})); } catch (e) {}
    var t = localStorage.getItem("vite-ui-theme") || (b && b.defaultMode) || "system";
    var dark = t === "dark" || (t === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
    if (dark) document.documentElement.classList.add("dark");
    if (b && b.theme) {
        const d = (m) => Object.keys(m || {}).map((k) => "--" + k + ":" + m[k] + ";").join("");
        const s = document.createElement("style");
        s.id = ${JSON.stringify(brandStyleId)};
        s.textContent = (b.theme.radius ? ":root:root{--radius:" + b.theme.radius + ";}" : "") +
            ":root:not(.dark){" + d(b.theme.light) + "}" + ":root.dark{" + d(b.theme.dark) + "}";
        document.head.append(s);
    }
    if (b && b.name) document.title = ${title};
})();`;
}
