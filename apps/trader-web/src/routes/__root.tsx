/// <reference types="vite/client" />
import {
    BrandProvider,
    brandHead,
    modeScript,
} from "@propfirmcore/ui/components/brand";
import { ConfirmProvider } from "@propfirmcore/ui/components/confirm-dialog";
import { Toaster } from "@propfirmcore/ui/components/sonner";
import { ThemeProvider } from "@propfirmcore/ui/components/theme-provider";
import type { QueryClient } from "@tanstack/react-query";
import { QueryClientProvider } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import {
    createRootRouteWithContext,
    HeadContent,
    Outlet,
    Scripts,
} from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useEffect } from "react";
import { captureReferral } from "@/features/affiliates/referral-cookie.ts";
import { fetchBrand } from "@/lib/api.ts";
import { getServerBrand } from "@/lib/server-brand.ts";
import appCss from "../index.css?url";

export const Route = createRootRouteWithContext<{
    queryClient: QueryClient;
}>()({
    // The root loader runs on the server, so the shell ships with the brand.
    ssr: "data-only",
    staleTime: Number.POSITIVE_INFINITY,
    loader: () => getServerBrand(),
    head: ({ loaderData }) => {
        const brand = brandHead(loaderData ?? null, "Trader");
        return {
            meta: [
                { charSet: "utf-8" },
                {
                    name: "viewport",
                    content: "width=device-width, initial-scale=1.0",
                },
                ...brand.meta,
            ],
            links: [{ rel: "stylesheet", href: appCss }, ...brand.links],
            styles: brand.styles,
        };
    },
    shellComponent: Shell,
    component: Root,
});

function Shell({ children }: { children: ReactNode }) {
    const brand = Route.useLoaderData();
    return (
        // The head script sets the mode class before React hydrates.
        <html lang="en" suppressHydrationWarning>
            <head>
                <HeadContent />
                <script
                    // biome-ignore lint/security/noDangerouslySetInnerHtml: trusted inline script built by modeScript from the firm's mode setting; must run before hydration to avoid a theme flash
                    dangerouslySetInnerHTML={{
                        __html: modeScript(brand?.defaultMode ?? "system"),
                    }}
                />
            </head>
            <body>
                {children}
                <Scripts />
            </body>
        </html>
    );
}

function Root() {
    const { queryClient } = Route.useRouteContext();
    const brand = Route.useLoaderData();
    // A referral link may land on any page.
    useEffect(() => void captureReferral(), []);
    return (
        <BrandProvider initial={brand ?? null} load={fetchBrand}>
            <ThemeProvider>
                <QueryClientProvider client={queryClient}>
                    <ConfirmProvider>
                        <Outlet />
                        <Toaster />
                    </ConfirmProvider>
                    <ReactQueryDevtools />
                </QueryClientProvider>
            </ThemeProvider>
        </BrandProvider>
    );
}
