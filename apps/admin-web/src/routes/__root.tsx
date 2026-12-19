/// <reference types="vite/client" />
import { BrandProvider, brandScript } from "@propfirmcore/ui/components/brand";
import { ConfirmProvider } from "@propfirmcore/ui/components/confirm-dialog";
import { Toaster } from "@propfirmcore/ui/components/sonner";
import { ThemeProvider } from "@propfirmcore/ui/components/theme-provider";
import { type QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import {
    createRootRouteWithContext,
    HeadContent,
    Outlet,
    Scripts,
} from "@tanstack/react-router";
import type { ReactNode } from "react";
import { fetchBrand } from "@/lib/api.ts";
import appCss from "../index.css?url";

export const Route = createRootRouteWithContext<{
    queryClient: QueryClient;
}>()({
    head: () => ({
        meta: [
            { charSet: "utf-8" },
            {
                name: "viewport",
                content: "width=device-width, initial-scale=1.0",
            },
            { title: "Admin" },
        ],
        links: [{ rel: "stylesheet", href: appCss }],
    }),
    shellComponent: Shell,
    component: Root,
});

function Shell({ children }: { children: ReactNode }) {
    return (
        // The head script sets the mode class before React hydrates.
        <html lang="en" suppressHydrationWarning>
            <head>
                <HeadContent />
                <script
                    // biome-ignore lint/security/noDangerouslySetInnerHtml: static script from our own code
                    dangerouslySetInnerHTML={{ __html: brandScript("Admin") }}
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
    return (
        <BrandProvider load={fetchBrand}>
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
