import type { ReactNode } from "react";
import { createContext, useContext, useEffect, useState } from "react";
import { useBrand } from "./brand";

type Theme = "dark" | "light" | "system";

interface ThemeProviderProps {
    children: ReactNode;
    defaultTheme?: Theme;
    storageKey?: string;
}

interface ThemeProviderState {
    setTheme: (theme: Theme) => void;
    theme: Theme;
}

const initialState: ThemeProviderState = {
    theme: "system",
    setTheme: () => null,
};

const ThemeProviderContext = createContext<ThemeProviderState>(initialState);

export function ThemeProvider({
    children,
    defaultTheme,
    storageKey = "vite-ui-theme",
}: ThemeProviderProps) {
    const brand = useBrand();
    // The user's own pick wins; until then follow the Firm's default mode.
    const [stored, setStored] = useState<Theme | null>(
        () => localStorage.getItem(storageKey) as Theme | null
    );
    const theme = stored ?? defaultTheme ?? brand?.defaultMode ?? "system";

    useEffect(() => {
        const root = window.document.documentElement;
        root.classList.remove("light", "dark");
        if (theme !== "system") {
            root.classList.add(theme);
            return;
        }
        const media = window.matchMedia("(prefers-color-scheme: dark)");
        const apply = () => {
            root.classList.toggle("dark", media.matches);
            root.classList.toggle("light", !media.matches);
        };
        apply();
        media.addEventListener("change", apply);
        return () => media.removeEventListener("change", apply);
    }, [theme]);

    return (
        <ThemeProviderContext.Provider
            value={{
                theme,
                setTheme: (next) => {
                    localStorage.setItem(storageKey, next);
                    setStored(next);
                },
            }}
        >
            {children}
        </ThemeProviderContext.Provider>
    );
}

export function useTheme() {
    return useContext(ThemeProviderContext);
}
